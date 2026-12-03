let jwksCache = null;
let jwksCacheExpiry = 0;

const EUROPEAN_COUNTRIES = [
  "AL", "AD", "AT", "BE", "BA", "BG", "BY", "CH", "CY", "CZ", "DE", "DK",
  "EE", "ES", "FI", "FR", "GB", "GR", "HR", "HU", "IE", "IS", "IT", "LI",
  "LT", "LU", "LV", "MC", "MD", "ME", "MK", "MT", "NL", "NO", "PL", "PT",
  "RO", "RS", "SE", "SI", "SK", "SM", "UA",
];

const GITHUB_REPOSITORY = "tiagorafael404/vazerk";
const GITHUB_BRANCH = "main";
const MAX_PRODUCT_IMAGE_SIZE = 10 * 1024 * 1024;

async function getGoogleJwks() {
  const now = Date.now();
  if (jwksCache && now < jwksCacheExpiry) {
    return jwksCache;
  }

  const response = await fetch(
    "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"
  );
  if (!response.ok) {
    throw new Error("Não foi possível carregar as chaves públicas do Firebase.");
  }

  jwksCache = await response.json();
  jwksCacheExpiry = now + 3600_000;
  return jwksCache;
}

function base64UrlToUint8Array(value) {
  let base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  while (base64.length % 4) {
    base64 += "=";
  }

  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function base64UrlDecode(value) {
  return new TextDecoder().decode(base64UrlToUint8Array(value));
}

async function verifyFirebaseToken(idToken, projectId) {
  const parts = idToken.split(".");
  if (parts.length !== 3) {
    throw new Error("Formato de token inválido.");
  }

  const header = JSON.parse(base64UrlDecode(parts[0]));
  const payload = JSON.parse(base64UrlDecode(parts[1]));
  if (header.alg !== "RS256" || typeof header.kid !== "string") {
    throw new Error("Cabeçalho de token inválido.");
  }

  const jwks = await getGoogleJwks();
  const key = jwks.keys.find((candidate) => candidate.kid === header.kid);
  if (!key) {
    jwksCacheExpiry = 0;
    throw new Error("Chave pública do token não encontrada.");
  }

  const cryptoKey = await crypto.subtle.importKey(
    "jwk",
    key,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"]
  );
  const signedData = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
  const valid = await crypto.subtle.verify(
    { name: "RSASSA-PKCS1-v1_5" },
    cryptoKey,
    base64UrlToUint8Array(parts[2]),
    signedData
  );
  if (!valid) {
    throw new Error("Assinatura do token inválida.");
  }

  const now = Math.floor(Date.now() / 1000);
  if (payload.aud !== projectId
    || payload.iss !== `https://securetoken.google.com/${projectId}`
    || typeof payload.sub !== "string"
    || payload.sub.length === 0
    || typeof payload.exp !== "number"
    || payload.exp <= now
    || typeof payload.iat !== "number"
    || payload.iat > now + 60) {
    throw new Error("Claims do token Firebase inválidas.");
  }

  return payload;
}

function converterPreco(priceString) {
  const cleaned = String(priceString).replace(/[^0-9,]/g, "");
  const value = Number.parseFloat(cleaned.replace(",", "."));
  if (!Number.isFinite(value)) {
    throw new Error(`Preço inválido: ${priceString}`);
  }
  return Math.round(value * 100);
}

async function authorizeAdmin(request, siteConfig, env, corsHeaders) {
  const authorization = await authorizeUser(request, siteConfig);
  if (authorization.response) {
    return {
      response: jsonResponse(
        await authorization.response.json(),
        authorization.response.status,
        corsHeaders
      ),
    };
  }

  const adminUids = String(env.ADMIN_UIDS || "")
    .split(/[,\s]+/)
    .filter(Boolean);
  if (adminUids.length === 0) {
    return {
      response: jsonResponse({ error: "A lista de administradores não está configurada." }, 503, corsHeaders),
    };
  }
  if (!adminUids.includes(authorization.user.sub)) {
    return {
      response: jsonResponse({ error: "Não tens permissão para gerir produtos." }, 403, corsHeaders),
    };
  }

  return { user: authorization.user };
}

async function getProducts(env, siteOrigin) {
  if (!env.x2scale_orders) {
    throw new Error("Base de dados de produtos não configurada.");
  }

  const result = await env.x2scale_orders.prepare(
    `SELECT product_json
     FROM products
     WHERE site_origin = ?1
     ORDER BY CASE WHEN product_id GLOB '[0-9]*' THEN 0 ELSE 1 END,
              CAST(product_id AS INTEGER),
              product_id`
  ).bind(siteOrigin).all();

  return result.results.map((row) => JSON.parse(row.product_json));
}

function isValidProductPrice(value) {
  return typeof value === "string"
    && /^\d+(?:[,.]\d{1,2})?\s*€?$/.test(value.trim());
}

function isValidProductId(value) {
  return typeof value === "string"
    && value.length > 0
    && value.length <= 128
    && /^[A-Za-z0-9_-]+$/.test(value);
}

function isSequentialProductId(value) {
  return typeof value === "string"
    && /^\d{2,}$/.test(value)
    && Number.isSafeInteger(Number(value));
}

function normalizeProduct(data, productId) {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("Os dados do produto são inválidos.");
  }
  if (typeof data.name !== "string" || !data.name.trim() || data.name.length > 160) {
    throw new Error("O nome do produto é obrigatório e deve ter até 160 caracteres.");
  }
  if (!isValidProductPrice(data.price)) {
    throw new Error("O preço deve ser válido, por exemplo 19,99€.");
  }
  if (data.category != null && (typeof data.category !== "string" || data.category.length > 100)) {
    throw new Error("A categoria deve ter até 100 caracteres.");
  }
  if (data.description != null
    && (typeof data.description !== "string" || data.description.length > 10000)) {
    throw new Error("A descrição deve ter até 10000 caracteres.");
  }

  const product = {
    id: productId,
    url: `item.html?item=${encodeURIComponent(productId)}`,
    name: data.name.trim(),
    price: data.price.trim(),
    description: typeof data.description === "string" ? data.description : "",
  };
  if (typeof data.category === "string" && data.category.trim()) {
    product.category = data.category.trim();
  }
  if (Number.isInteger(data.golf)) {
    product.golf = data.golf;
  }

  for (const key of ["image", "image2", "image3", "image4"]) {
    const value = data[key];
    if (value == null || value === "") {
      continue;
    }
    if (typeof value !== "string" || value.length > 2048
      || value.startsWith("//")
      || (!/^https?:\/\//i.test(value) && value.includes(":"))) {
      throw new Error(`O caminho de ${key} não é válido.`);
    }
    product[key] = value;
  }
  if (!product.image) {
    throw new Error("Adiciona pelo menos uma imagem ao produto.");
  }

  if (data.select != null) {
    if (typeof data.select !== "object" || Array.isArray(data.select)) {
      throw new Error("As opções do produto são inválidas.");
    }
    const label = typeof data.select.label === "string" ? data.select.label.trim() : "";
    const options = data.select.options;
    if (!label || label.length > 100 || !Array.isArray(options) || options.length === 0 || options.length > 100) {
      throw new Error("Indica um rótulo e pelo menos uma opção para o produto.");
    }
    const usedIds = new Set();
    product.select = {
      label,
      options: options.map((option, index) => {
        if (!option || typeof option !== "object"
          || typeof option.name !== "string"
          || !option.name.trim()
          || option.name.length > 100) {
          throw new Error(`O nome da opção ${index + 1} é inválido.`);
        }
        const optionId = option.id == null || option.id === "" ? String(index + 1) : String(option.id);
        if (usedIds.has(optionId)) {
          throw new Error("Os IDs das opções devem ser únicos.");
        }
        usedIds.add(optionId);
        const normalizedOption = { id: optionId, name: option.name.trim() };
        if (option.price != null && option.price !== "") {
          const optionPrice = String(option.price).trim();
          if (!isValidProductPrice(optionPrice)) {
            throw new Error(`O preço da opção ${index + 1} não é válido.`);
          }
          normalizedOption.price = optionPrice;
        }
        return normalizedOption;
      }),
    };
  }

  return product;
}

async function reserveProductId(env, siteOrigin) {
  const updatedAt = new Date().toISOString();
  await env.x2scale_orders.prepare(
    `INSERT OR IGNORE INTO product_id_sequence (site_origin, last_number, updated_at)
     SELECT ?1,
       COALESCE(MAX(CASE
         WHEN product_id <> '' AND product_id NOT GLOB '*[^0-9]*'
         THEN CAST(product_id AS INTEGER)
       END), 0),
       ?2
     FROM products
     WHERE site_origin = ?1`
  ).bind(siteOrigin, updatedAt).run();

  const sequence = await env.x2scale_orders.prepare(
    `UPDATE product_id_sequence
     SET last_number = last_number + 1, updated_at = ?2
     WHERE site_origin = ?1
     RETURNING last_number`
  ).bind(siteOrigin, updatedAt).first();
  const lastNumber = sequence && Number(sequence.last_number);
  if (!Number.isSafeInteger(lastNumber) || lastNumber < 1) {
    throw new Error("Não foi possível reservar um ID para o produto.");
  }

  const productId = String(lastNumber).padStart(2, "0");
  await env.x2scale_orders.prepare(
    `INSERT INTO product_id_reservations (site_origin, product_id, created_at)
     VALUES (?1, ?2, ?3)`
  ).bind(siteOrigin, productId, updatedAt).run();
  return productId;
}

async function handleReserveProductId(env, siteConfig, corsHeaders) {
  if (!env.x2scale_orders) {
    return jsonResponse({ error: "Base de dados de produtos não configurada." }, 503, corsHeaders);
  }

  try {
    const productId = await reserveProductId(env, siteConfig.siteOrigin);
    return jsonResponse({ productId }, 201, corsHeaders);
  } catch (error) {
    console.error("Erro ao reservar ID do produto:", error);
    return jsonResponse({ error: "Não foi possível reservar um ID para o produto." }, 500, corsHeaders);
  }
}

async function handleSaveProduct(request, env, siteConfig, corsHeaders, productId) {
  if (!env.x2scale_orders) {
    return jsonResponse({ error: "Base de dados de produtos não configurada." }, 503, corsHeaders);
  }

  let data;
  try {
    data = await request.json();
  } catch (error) {
    return jsonResponse({ error: "JSON inválido." }, 400, corsHeaders);
  }

  let cleanupImagePaths = [];
  if (data && Object.prototype.hasOwnProperty.call(data, "cleanupImagePaths")) {
    if (!Array.isArray(data.cleanupImagePaths) || data.cleanupImagePaths.length > 32) {
      return jsonResponse({ error: "A lista de imagens antigas é inválida." }, 400, corsHeaders);
    }
    cleanupImagePaths = Array.from(new Set(data.cleanupImagePaths));
  }

  const isNewProduct = !productId;
  if (isNewProduct) {
    const requestedId = data && data.id;
    if (!isSequentialProductId(requestedId)) {
      return jsonResponse({ error: "ID de produto inválido." }, 400, corsHeaders);
    }
    productId = requestedId;
    const existing = await env.x2scale_orders.prepare(
      "SELECT product_id FROM products WHERE site_origin = ?1 AND product_id = ?2"
    ).bind(siteConfig.siteOrigin, productId).first();
    if (existing) {
      return jsonResponse({ error: "Já existe um produto com este ID." }, 409, corsHeaders);
    }
    const reservation = await env.x2scale_orders.prepare(
      "SELECT product_id FROM product_id_reservations WHERE site_origin = ?1 AND product_id = ?2"
    ).bind(siteConfig.siteOrigin, productId).first();
    if (!reservation) {
      return jsonResponse({ error: "O ID do produto não foi reservado." }, 409, corsHeaders);
    }
  } else {
    const existing = await env.x2scale_orders.prepare(
      "SELECT product_id FROM products WHERE site_origin = ?1 AND product_id = ?2"
    ).bind(siteConfig.siteOrigin, productId).first();
    if (!existing) {
      return jsonResponse({ error: "Produto não encontrado." }, 404, corsHeaders);
    }
  }

  if (cleanupImagePaths.length > 0) {
    if (isNewProduct || cleanupImagePaths.some((path) => !isGitHubProductImagePath(path, productId))) {
      return jsonResponse({ error: "A lista de imagens antigas contém caminhos inválidos." }, 400, corsHeaders);
    }
    if (!env.GITHUB_TOKEN) {
      return jsonResponse({ error: "O segredo GITHUB_TOKEN não está configurado no Worker." }, 503, corsHeaders);
    }
  }

  let product;
  try {
    product = normalizeProduct(data, productId);
  } catch (error) {
    return jsonResponse({ error: error.message || "Dados do produto inválidos." }, 400, corsHeaders);
  }

  try {
    const updatedAt = new Date().toISOString();
    if (isNewProduct) {
      const results = await env.x2scale_orders.batch([
        env.x2scale_orders.prepare(
          `INSERT INTO products (site_origin, product_id, product_json, updated_at)
           SELECT ?1, ?2, ?3, ?4
           WHERE EXISTS (
             SELECT 1 FROM product_id_reservations
             WHERE site_origin = ?1 AND product_id = ?2
           )`
        ).bind(siteConfig.siteOrigin, productId, JSON.stringify(product), updatedAt),
        env.x2scale_orders.prepare(
          "DELETE FROM product_id_reservations WHERE site_origin = ?1 AND product_id = ?2"
        ).bind(siteConfig.siteOrigin, productId),
      ]);
      if (!results[0] || results[0].meta.changes !== 1) {
        return jsonResponse({ error: "O ID do produto já não está reservado." }, 409, corsHeaders);
      }
    } else {
      await env.x2scale_orders.prepare(
        `INSERT INTO products (site_origin, product_id, product_json, updated_at)
         VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(site_origin, product_id) DO UPDATE SET
           product_json = excluded.product_json,
           updated_at = excluded.updated_at`
      ).bind(
        siteConfig.siteOrigin,
        productId,
        JSON.stringify(product),
        updatedAt
      ).run();
    }

  } catch (error) {
    if (isNewProduct && /UNIQUE constraint failed/.test(String(error.message))) {
      return jsonResponse({ error: "Já existe um produto com este ID." }, 409, corsHeaders);
    }
    console.error("Erro ao guardar produto:", error);
    return jsonResponse({ error: "Não foi possível guardar o produto." }, 500, corsHeaders);
  }

  if (cleanupImagePaths.length > 0) {
    const referencedImagePaths = new Set(
      ["image", "image2", "image3", "image4"]
        .map((key) => product[key])
        .filter((path) => typeof path === "string")
    );
    const pathsToDelete = cleanupImagePaths.filter((path) => !referencedImagePaths.has(path));
    try {
      const files = await getGitHubProductFiles(env.GITHUB_TOKEN, productId);
      const filesByPath = new Map(files.map((file) => [file.path, file]));
      for (const path of pathsToDelete) {
        const file = filesByPath.get(path);
        if (file) {
          await deleteGitHubProductFile(
            env.GITHUB_TOKEN,
            file,
            `Remove replaced image for product ${productId}`
          );
        }
      }
    } catch (error) {
      console.error("O produto foi guardado, mas não foi possível apagar imagens antigas:", error);
      return jsonResponse({
        error: "O produto foi guardado, mas não foi possível apagar as imagens antigas. " + error.message,
      }, 502, corsHeaders);
    }
  }

  return jsonResponse({ product }, isNewProduct ? 201 : 200, corsHeaders);
}

function getGitHubHeaders(token) {
  return {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "User-Agent": "vazerk-worker",
    "X-GitHub-Api-Version": "2022-11-28",
  };
}

function encodeGitHubPath(path) {
  return path.split("/").map(encodeURIComponent).join("/");
}

function isGitHubProductImagePath(path, productId) {
  return typeof path === "string"
    && path.startsWith(`p/${productId}/`)
    && /^p\/[A-Za-z0-9_-]+\/\d{2,}\.(?:jpg|png|webp|gif)$/.test(path);
}

function getStripeProductImageUrl(imagePath, siteOrigin) {
  if (typeof imagePath !== "string" || !imagePath.trim()) {
    return null;
  }
  if (/^https?:\/\//i.test(imagePath)) {
    return imagePath;
  }

  const normalizedPath = imagePath.replace(/^\/+/, "");
  if (normalizedPath.startsWith("p/")) {
    return `https://raw.githubusercontent.com/${GITHUB_REPOSITORY}/${GITHUB_BRANCH}/${encodeGitHubPath(normalizedPath)}`;
  }
  return new URL(imagePath, `${siteOrigin}/`).href;
}

async function getGitHubProductFiles(token, productId) {
  const productDirectory = `p/${productId}`;
  const listDirectory = async (directory) => {
    const response = await fetch(
      `https://api.github.com/repos/${GITHUB_REPOSITORY}/contents/${encodeGitHubPath(directory)}?ref=${encodeURIComponent(GITHUB_BRANCH)}`,
      { headers: getGitHubHeaders(token) }
    );
    if (response.status === 404 && directory === productDirectory) {
      return [];
    }
    if (response.status === 404) {
      throw new Error(`A pasta ${directory} deixou de estar disponível no GitHub.`);
    }
    if (!response.ok) {
      const details = await response.text();
      console.error("Erro ao consultar imagens do produto no GitHub:", response.status, details);
      throw new Error(`GitHub respondeu com HTTP ${response.status} ao consultar as imagens.`);
    }

    const entries = await response.json();
    if (!Array.isArray(entries)) {
      throw new Error("A resposta do GitHub sobre as imagens do produto é inválida.");
    }

    const files = [];
    for (const entry of entries) {
      if (!entry || typeof entry.path !== "string"
        || !entry.path.startsWith(`${productDirectory}/`)
        || entry.path.split("/").some((part) => part === "." || part === "..")) {
        throw new Error("O GitHub devolveu um caminho inválido na pasta do produto.");
      }
      if (entry.type === "file" && typeof entry.sha === "string") {
        files.push({ path: entry.path, sha: entry.sha });
      } else if (entry.type === "dir") {
        files.push(...await listDirectory(entry.path));
      } else {
        throw new Error(`Não foi possível identificar um ficheiro em ${entry.path}.`);
      }
    }
    return files;
  };

  return listDirectory(productDirectory);
}

async function deleteGitHubProductFolder(token, productId) {
  const files = await getGitHubProductFiles(token, productId);
  for (const file of files) {
    await deleteGitHubProductFile(token, file, `Delete images for product ${productId}`);
  }
}

async function deleteGitHubProductFile(token, file, message) {
  const response = await fetch(
    `https://api.github.com/repos/${GITHUB_REPOSITORY}/contents/${encodeGitHubPath(file.path)}`,
    {
      method: "DELETE",
      headers: {
        ...getGitHubHeaders(token),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        message,
        sha: file.sha,
        branch: GITHUB_BRANCH,
      }),
    }
  );
  if (!response.ok) {
    const details = await response.text();
    console.error("Erro ao apagar imagem do produto no GitHub:", response.status, file.path, details);
    throw new Error(`GitHub respondeu com HTTP ${response.status} ao apagar ${file.path}.`);
  }
}

async function replaceGitHubProductImage(token, productId, imageNumber, extension, bytes, previousPath) {
  const paddedNumber = String(imageNumber).padStart(2, "0");
  const imagePath = `p/${productId}/${paddedNumber}.${extension}`;
  const files = await getGitHubProductFiles(token, productId);
  const existingTarget = files.find((file) => file.path === imagePath);
  const response = await fetch(
    `https://api.github.com/repos/${GITHUB_REPOSITORY}/contents/${encodeGitHubPath(imagePath)}`,
    {
      method: "PUT",
      headers: {
        ...getGitHubHeaders(token),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        message: `Replace image ${paddedNumber} for product ${productId}`,
        content: imageBytesToBase64(bytes),
        branch: GITHUB_BRANCH,
        ...(existingTarget ? { sha: existingTarget.sha } : {}),
      }),
    }
  );
  if (!response.ok) {
    const details = await response.text();
    console.error("Erro ao substituir imagem do produto no GitHub:", response.status, imagePath, details);
    throw new Error(`GitHub respondeu com HTTP ${response.status} ao substituir ${imagePath}.`);
  }

  const filesToDelete = files.filter((file) => {
    const filename = file.path.slice(file.path.lastIndexOf("/") + 1);
    const hasSameNumber = filename.startsWith(`${paddedNumber}.`);
    return file.path !== imagePath
      && isGitHubProductImagePath(file.path, productId)
      && (hasSameNumber || file.path === previousPath);
  });
  const cleanupPaths = new Set(filesToDelete.map((file) => file.path));
  if (previousPath && previousPath !== imagePath) {
    cleanupPaths.add(previousPath);
  }

  return { path: imagePath, cleanupPaths: Array.from(cleanupPaths) };
}

async function reserveProductImageNumber(env, productId) {
  const sequenceKey = `github-product-images:${productId}`;
  const current = await env.x2scale_orders.prepare(
    "SELECT last_number FROM product_image_sequence WHERE sequence_key = ?1"
  ).bind(sequenceKey).first();
  const nextCandidate = current
    ? Number(current.last_number) + 1
    : 1;

  if (!Number.isSafeInteger(nextCandidate) || nextCandidate < 1) {
    throw new Error("O próximo número de imagem não é válido.");
  }

  const reserved = await env.x2scale_orders.prepare(
    `INSERT INTO product_image_sequence (sequence_key, last_number, updated_at)
     VALUES (?1, ?2, ?3)
     ON CONFLICT(sequence_key) DO UPDATE SET
       last_number = MAX(product_image_sequence.last_number + 1, excluded.last_number),
       updated_at = excluded.updated_at
     RETURNING last_number`
  ).bind(
    sequenceKey,
    nextCandidate,
    new Date().toISOString()
  ).first();

  const number = reserved && Number(reserved.last_number);
  if (!Number.isSafeInteger(number) || number < 1) {
    throw new Error("Não foi possível reservar um número para a imagem.");
  }
  return number;
}

async function releaseProductImageNumber(env, productId, number) {
  const sequenceKey = `github-product-images:${productId}`;
  if (number === 1) {
    await env.x2scale_orders.prepare(
      "DELETE FROM product_image_sequence WHERE sequence_key = ?1 AND last_number = ?2"
    ).bind(sequenceKey, number).run();
    return;
  }

  await env.x2scale_orders.prepare(
    `UPDATE product_image_sequence
     SET last_number = ?2, updated_at = ?3
     WHERE sequence_key = ?1 AND last_number = ?4`
  ).bind(
    sequenceKey,
    number - 1,
    new Date().toISOString(),
    number
  ).run();
}

function getProductImageExtension(mimeType) {
  const extensions = {
    "image/gif": "gif",
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
  };
  return extensions[mimeType] || null;
}

function hasValidImageSignature(bytes, mimeType) {
  const matches = (offset, values) => values.every((value, index) => bytes[offset + index] === value);
  if (mimeType === "image/png") {
    return bytes.length >= 8 && matches(0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  }
  if (mimeType === "image/jpeg") {
    return bytes.length >= 3 && matches(0, [0xff, 0xd8, 0xff]);
  }
  if (mimeType === "image/gif") {
    return bytes.length >= 6
      && String.fromCharCode(...bytes.subarray(0, 6)).match(/^GIF8[79]a$/) !== null;
  }
  if (mimeType === "image/webp") {
    return bytes.length >= 12
      && String.fromCharCode(...bytes.subarray(0, 4)) === "RIFF"
      && String.fromCharCode(...bytes.subarray(8, 12)) === "WEBP";
  }
  return false;
}

function imageBytesToBase64(bytes) {
  const chunks = [];
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + chunkSize)));
  }
  return btoa(chunks.join(""));
}

async function handleDeleteProduct(env, siteConfig, corsHeaders, productId) {
  if (siteConfig.siteOrigin !== "https://vazerk.com") {
    return jsonResponse({ error: "A eliminação de produtos só está disponível para Vazerk." }, 403, corsHeaders);
  }
  if (!isValidProductId(productId)) {
    return jsonResponse({ error: "ID de produto inválido." }, 400, corsHeaders);
  }
  if (!env.x2scale_orders) {
    return jsonResponse({ error: "Base de dados de produtos não configurada." }, 503, corsHeaders);
  }
  if (!env.GITHUB_TOKEN) {
    return jsonResponse({ error: "O segredo GITHUB_TOKEN não está configurado no Worker." }, 503, corsHeaders);
  }

  let product;
  try {
    product = await env.x2scale_orders.prepare(
      "SELECT product_id FROM products WHERE site_origin = ?1 AND product_id = ?2"
    ).bind(siteConfig.siteOrigin, productId).first();
  } catch (error) {
    console.error("Erro ao procurar produto para apagar:", error);
    return jsonResponse({ error: "Não foi possível verificar o produto." }, 500, corsHeaders);
  }
  if (!product) {
    return jsonResponse({ error: "Produto não encontrado." }, 404, corsHeaders);
  }

  try {
    await deleteGitHubProductFolder(env.GITHUB_TOKEN, productId);
  } catch (error) {
    console.error("Erro ao apagar imagens do produto:", error);
    return jsonResponse({
      error: "Não foi possível apagar todas as imagens no GitHub. O produto continua guardado; tenta novamente.",
    }, 502, corsHeaders);
  }

  try {
    const result = await env.x2scale_orders.prepare(
      "DELETE FROM products WHERE site_origin = ?1 AND product_id = ?2"
    ).bind(siteConfig.siteOrigin, productId).run();
    if (result.meta.changes !== 1) {
      return jsonResponse({ error: "O produto já não existe na base de dados." }, 404, corsHeaders);
    }
    return jsonResponse({ deleted: true, productId }, 200, corsHeaders);
  } catch (error) {
    console.error("Erro ao apagar produto da base de dados:", error);
    return jsonResponse({
      error: "As imagens foram apagadas, mas não foi possível apagar o produto da base de dados. Tenta novamente.",
    }, 500, corsHeaders);
  }
}

async function handleUploadProductImage(request, env, siteConfig, corsHeaders) {
  if (siteConfig.siteOrigin !== "https://vazerk.com") {
    return jsonResponse({ error: "O envio de imagens está disponível apenas para Vazerk." }, 403, corsHeaders);
  }
  if (!env.x2scale_orders) {
    return jsonResponse({ error: "Base de dados de produtos não configurada." }, 503, corsHeaders);
  }
  if (!env.GITHUB_TOKEN) {
    return jsonResponse({ error: "O segredo GITHUB_TOKEN não está configurado no Worker." }, 503, corsHeaders);
  }
  if (!(request.headers.get("Content-Type") || "").toLowerCase().startsWith("multipart/form-data")) {
    return jsonResponse({ error: "Envia a imagem como formulário multipart." }, 400, corsHeaders);
  }

  let formData;
  try {
    formData = await request.formData();
  } catch (error) {
    return jsonResponse({ error: "Não foi possível ler o ficheiro enviado." }, 400, corsHeaders);
  }

  const file = formData.get("image");
  if (!file || typeof file.arrayBuffer !== "function" || !Number.isSafeInteger(file.size)) {
    return jsonResponse({ error: "Seleciona um ficheiro de imagem válido." }, 400, corsHeaders);
  }
  if (file.size < 1 || file.size > MAX_PRODUCT_IMAGE_SIZE) {
    return jsonResponse({ error: "A imagem deve ter entre 1 byte e 10 MB." }, 400, corsHeaders);
  }
  const productId = formData.get("productId");
  if (!isValidProductId(productId)) {
    return jsonResponse({ error: "ID de produto inválido." }, 400, corsHeaders);
  }
  let uploadTarget;
  try {
    uploadTarget = await env.x2scale_orders.prepare(
      `SELECT product_id FROM products
       WHERE site_origin = ?1 AND product_id = ?2
       UNION ALL
       SELECT product_id FROM product_id_reservations
       WHERE site_origin = ?1 AND product_id = ?2
       LIMIT 1`
    ).bind(siteConfig.siteOrigin, productId).first();
  } catch (error) {
    console.error("Erro ao validar o produto antes do upload:", error);
    return jsonResponse({ error: "Não foi possível validar o produto para o upload." }, 500, corsHeaders);
  }
  if (!uploadTarget) {
    return jsonResponse({ error: "O produto não existe nem tem um ID reservado." }, 404, corsHeaders);
  }

  const mimeType = String(file.type || "").toLowerCase();
  const extension = getProductImageExtension(mimeType);
  if (!extension) {
    return jsonResponse({ error: "Formato não suportado. Usa JPEG, PNG, WebP ou GIF." }, 400, corsHeaders);
  }
  const imageNumberValue = formData.get("imageNumber");
  let replacementNumber = null;
  if (imageNumberValue !== null) {
    if (typeof imageNumberValue !== "string" || !/^[1-4]$/.test(imageNumberValue)) {
      return jsonResponse({ error: "A posição da imagem a substituir é inválida." }, 400, corsHeaders);
    }
    replacementNumber = Number(imageNumberValue);
  }
  const previousPathValue = formData.get("previousPath");
  let previousPath = null;
  if (previousPathValue !== null) {
    if (replacementNumber === null || !isGitHubProductImagePath(previousPathValue, productId)) {
      return jsonResponse({ error: "O caminho da imagem anterior é inválido." }, 400, corsHeaders);
    }
    previousPath = previousPathValue;
  }

  let bytes;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch (error) {
    return jsonResponse({ error: "Não foi possível ler o ficheiro de imagem." }, 400, corsHeaders);
  }
  if (!hasValidImageSignature(bytes, mimeType)) {
    return jsonResponse({ error: "O conteúdo do ficheiro não corresponde ao formato de imagem indicado." }, 400, corsHeaders);
  }

  if (replacementNumber !== null) {
    try {
      const replacement = await replaceGitHubProductImage(
        env.GITHUB_TOKEN,
        productId,
        replacementNumber,
        extension,
        bytes,
        previousPath
      );
      return jsonResponse(replacement, 200, corsHeaders);
    } catch (error) {
      console.error("Erro ao substituir imagem no GitHub:", error);
      return jsonResponse({
        error: error.message || "Não foi possível substituir a imagem no GitHub.",
      }, 502, corsHeaders);
    }
  }

  try {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const number = await reserveProductImageNumber(env, productId);
      const filename = `${String(number).padStart(2, "0")}.${extension}`;
      const imagePath = `p/${productId}/${filename}`;
      const response = await fetch(
        `https://api.github.com/repos/${GITHUB_REPOSITORY}/contents/${imagePath}`,
        {
          method: "PUT",
          headers: {
            ...getGitHubHeaders(env.GITHUB_TOKEN),
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            message: `Add image ${filename} for product ${productId}`,
            content: imageBytesToBase64(bytes),
            branch: GITHUB_BRANCH,
          }),
        }
      );

      if (response.ok) {
        return jsonResponse({ path: imagePath, cleanupPaths: [] }, 201, corsHeaders);
      }
      if (response.status === 409 || response.status === 422) {
        continue;
      }

      if (response.status === 401 || response.status === 403) {
        console.error("Erro do GitHub ao guardar imagem:", response.status, await response.text());
        await releaseProductImageNumber(env, productId, number);
        return jsonResponse({
          error: "O GitHub recusou o acesso. Verifica as permissões do segredo GITHUB_TOKEN.",
        }, 502, corsHeaders);
      }
      console.error("Erro do GitHub ao guardar imagem:", response.status, await response.text());
      return jsonResponse({
        error: `O GitHub não conseguiu guardar a imagem (HTTP ${response.status}).`,
      }, 502, corsHeaders);
    }

    return jsonResponse({
      error: "Não foi possível encontrar um nome de imagem livre. Tenta novamente.",
    }, 409, corsHeaders);
  } catch (error) {
    console.error("Erro ao reservar ou enviar imagem para o GitHub:", error);
    return jsonResponse({
      error: "Não foi possível enviar a imagem. Confirma a migração D1 e o acesso ao GitHub.",
    }, 500, corsHeaders);
  }
}

function getSiteConfig(origin, env) {
  const sites = {
    "https://vazerk.com": {
      stripeKey: env.vazerk,
      projectId: env.FIREBASE_PROJECT_ID,
      siteOrigin: "https://vazerk.com",
    },
    "https://rafapage.com": {
      stripeKey: env.rafapage,
      projectId: env.FIREBASE_PROJECT_ID_2,
      siteOrigin: "https://rafapage.com",
    },
  };
  return sites[origin] || null;
}

function getCorsHeaders(origin) {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Cache-Control": "no-store",
    "Vary": "Origin",
  };
}

function jsonResponse(data, status, corsHeaders) {
  return Response.json(data, { status, headers: corsHeaders });
}

async function authorizeUser(request, siteConfig) {
  const authHeader = request.headers.get("Authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return { response: jsonResponse({ error: "Autenticação necessária." }, 401) };
  }

  if (!siteConfig.projectId) {
    return { response: jsonResponse({ error: "Projeto Firebase não configurado." }, 500) };
  }

  try {
    const user = await verifyFirebaseToken(authHeader.slice(7), siteConfig.projectId);
    return { user };
  } catch (error) {
    return {
      response: jsonResponse({ error: "Token Firebase inválido." }, 401),
    };
  }
}

async function handleCreateCheckout(request, env, origin, siteConfig, user, corsHeaders) {
  if (!siteConfig.stripeKey) {
    return jsonResponse({ error: "Chave Stripe não configurada." }, 500, corsHeaders);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "JSON inválido." }, 400, corsHeaders);
  }

  let items;
  if (Array.isArray(body.items)) {
    items = body.items;
  } else if (body.productId != null) {
    items = [{ productId: body.productId, optionId: body.optionId, quantity: 1 }];
  } else {
    return jsonResponse({ error: "Carrinho vazio." }, 400, corsHeaders);
  }

  if (items.length === 0) {
    return jsonResponse({ error: "Carrinho vazio." }, 400, corsHeaders);
  }

  let catalog;
  try {
    if (!env.x2scale_orders) {
      throw new Error("Base de dados de produtos não configurada.");
    }
    catalog = await getProducts(env, siteConfig.siteOrigin);
    if (catalog.length === 0 && siteConfig.siteOrigin !== "https://vazerk.com") {
      const itemsResponse = await fetch(`${origin}/items.json`);
      if (!itemsResponse.ok) {
        throw new Error("Erro ao carregar produtos estáticos.");
      }
      catalog = await itemsResponse.json();
    }
  } catch (error) {
    console.error("Erro ao carregar catálogo para checkout:", error);
    return jsonResponse({ error: "Erro ao carregar produtos." }, 500, corsHeaders);
  }

  const lineItems = [];
  for (const item of items) {
    const productId = item && item.productId;
    if (productId == null) {
      return jsonResponse({ error: "Produto em falta no carrinho." }, 400, corsHeaders);
    }

    const product = catalog.find((candidate) => String(candidate.id) === String(productId));
    if (!product) {
      return jsonResponse({ error: `Produto não encontrado: ${productId}` }, 404, corsHeaders);
    }

    const quantity = item.quantity != null ? Number(item.quantity) : 1;
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) {
      return jsonResponse({
        error: `Quantidade inválida (${quantity}) para o produto ${productId}`,
      }, 400, corsHeaders);
    }

    let name = product.name;
    let unitAmount;
    const optionId = item.optionId;
    if (optionId != null) {
      const options = product.select?.options || product.options || product.opcoes || [];
      const option = options.find((candidate) => String(candidate.id) === String(optionId));
      if (!option) {
        return jsonResponse({
          error: `Opção não encontrada: ${optionId} no produto ${productId}`,
        }, 404, corsHeaders);
      }

      name = `${product.name} — ${option.name || option.nome || optionId}`;
      const optionPrice = option.price != null
        ? option.price
        : option.preco != null ? option.preco : product.price;
      unitAmount = converterPreco(optionPrice);
    } else {
      unitAmount = converterPreco(product.price);
    }

    let productUrl = `${origin}/item.html?item=${encodeURIComponent(productId)}`;
    if (optionId != null) {
      productUrl += `&option=${encodeURIComponent(optionId)}`;
    }

    lineItems.push({
      quantity: String(quantity),
      name,
      unitAmount: String(unitAmount),
      url: productUrl,
      productId: String(productId),
      images: ["image", "image2", "image3", "image4"]
        .map((key) => getStripeProductImageUrl(product[key], origin))
        .filter(Boolean),
    });
  }

  const params = new URLSearchParams({
    mode: "payment",
    "phone_number_collection[enabled]": "true",
    billing_address_collection: "required",
    customer_creation: "always",
    success_url: `${origin}/success.html`,
    cancel_url: `${origin}/cancel.html`,
    client_reference_id: user.sub,
    "metadata[uid]": user.sub,
    "metadata[firebase_project_id]": siteConfig.projectId,
    "metadata[site_origin]": origin,
  });

  lineItems.forEach((lineItem, index) => {
    params.append(`line_items[${index}][quantity]`, lineItem.quantity);
    params.append(`line_items[${index}][price_data][currency]`, "eur");
    params.append(`line_items[${index}][price_data][unit_amount]`, lineItem.unitAmount);
    params.append(`line_items[${index}][price_data][product_data][name]`, lineItem.name);
    lineItem.images.forEach((imageUrl, imageIndex) => {
      params.append(
        `line_items[${index}][price_data][product_data][images][${imageIndex}]`,
        imageUrl
      );
    });
    params.append(
      `line_items[${index}][price_data][product_data][description]`,
      lineItem.url
    );
    params.append(
      `line_items[${index}][price_data][product_data][metadata][url]`,
      lineItem.url
    );
    params.append(
      `line_items[${index}][price_data][product_data][metadata][productId]`,
      lineItem.productId
    );
  });

  EUROPEAN_COUNTRIES.forEach((country, index) => {
    params.append(`shipping_address_collection[allowed_countries][${index}]`, country);
  });

  const stripeResponse = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${siteConfig.stripeKey}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: params,
  });
  const session = await stripeResponse.json();
  if (!stripeResponse.ok || typeof session.url !== "string") {
    console.error("Erro Stripe ao criar checkout:", session);
    return jsonResponse({ error: "Não foi possível criar o checkout." }, 502, corsHeaders);
  }

  return jsonResponse({ url: session.url }, 200, corsHeaders);
}

async function handleGetOrders(env, siteConfig, user, corsHeaders) {
  if (!env.x2scale_orders) {
    return jsonResponse({ error: "Base de dados de pedidos não configurada." }, 500, corsHeaders);
  }

  try {
    const result = await env.x2scale_orders.prepare(
      `SELECT order_id, payment_intent_id, status, currency, total, items_json, created_at
       FROM orders
       WHERE uid = ?1 AND firebase_project_id = ?2
       ORDER BY created_at DESC`
    ).bind(user.sub, siteConfig.projectId).all();

    const orders = result.results.map((row) => ({
      id: row.order_id,
      paymentIntentId: row.payment_intent_id,
      status: row.status,
      currency: row.currency,
      total: row.total,
      createdAt: row.created_at,
      items: JSON.parse(row.items_json),
    }));

    return jsonResponse({ orders }, 200, corsHeaders);
  } catch (error) {
    console.error("Erro ao consultar pedidos:", error);
    return jsonResponse({ error: "Não foi possível carregar os pedidos." }, 500, corsHeaders);
  }
}

async function handleGetProducts(env, siteConfig, corsHeaders) {
  try {
    const products = await getProducts(env, siteConfig.siteOrigin);
    return jsonResponse({ products }, 200, corsHeaders);
  } catch (error) {
    console.error("Erro ao consultar produtos:", error);
    return jsonResponse({ error: "Não foi possível carregar os produtos." }, 500, corsHeaders);
  }
}

function hexToUint8Array(hex) {
  if (!/^(?:[0-9a-f]{2})+$/i.test(hex)) {
    return null;
  }

  const bytes = new Uint8Array(hex.length / 2);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

async function verifyStripeSignature(payload, signatureHeader, secret) {
  if (!secret || !signatureHeader) {
    return false;
  }

  const values = signatureHeader.split(",").reduce((result, part) => {
    const separator = part.indexOf("=");
    if (separator > 0) {
      const key = part.slice(0, separator);
      (result[key] || (result[key] = [])).push(part.slice(separator + 1));
    }
    return result;
  }, {});
  const timestamp = Number(values.t && values.t[0]);
  if (!Number.isInteger(timestamp) || Math.abs(Date.now() / 1000 - timestamp) > 300) {
    return false;
  }

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"]
  );
  const signedPayload = new TextEncoder().encode(`${timestamp}.${payload}`);

  for (const signature of values.v1 || []) {
    const bytes = hexToUint8Array(signature);
    if (bytes && await crypto.subtle.verify("HMAC", key, bytes, signedPayload)) {
      return true;
    }
  }
  return false;
}

async function getStripeLineItems(sessionId, stripeKey) {
  const items = [];
  let startingAfter = null;

  while (true) {
    const url = new URL(
      `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}/line_items`
    );
    url.searchParams.set("limit", "100");
    url.searchParams.append("expand[]", "data.price.product");
    if (startingAfter) {
      url.searchParams.set("starting_after", startingAfter);
    }

    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${stripeKey}` },
    });
    const data = await response.json();
    if (!response.ok || !Array.isArray(data.data)) {
      throw new Error("Não foi possível obter os itens do checkout no Stripe.");
    }

    data.data.forEach((lineItem) => {
      const quantity = Number(lineItem.quantity);
      const unitAmount = lineItem.price && lineItem.price.unit_amount;
      const product = lineItem.price && lineItem.price.product;
      const productId = product && typeof product === "object"
        && product.metadata && product.metadata.productId;
      const fallbackUnitAmount = quantity > 0
        ? Math.round(Number(lineItem.amount_subtotal) / quantity)
        : NaN;
      const amount = Number.isSafeInteger(unitAmount) ? unitAmount : fallbackUnitAmount;
      const productName = product && typeof product === "object" && product.name;
      const description = typeof lineItem.description === "string"
        && !lineItem.description.startsWith("http")
        ? lineItem.description
        : null;

      if (!Number.isInteger(quantity) || quantity < 1
        || !Number.isSafeInteger(amount) || amount < 0
        || !(typeof productName === "string" || description)) {
        throw new Error("Os itens do checkout Stripe são inválidos.");
      }

      items.push({
        name: productName || description,
        quantity,
        unitAmount: amount,
        productId: typeof productId === "string" ? productId : null,
      });
    });

    if (!data.has_more || data.data.length === 0) {
      break;
    }
    startingAfter = data.data[data.data.length - 1].id;
  }

  return items;
}

async function savePaidOrder(session, env) {
  const uid = session.metadata && session.metadata.uid;
  const projectId = session.metadata && session.metadata.firebase_project_id;
  if (typeof uid !== "string" || !uid
    || typeof projectId !== "string" || !projectId
    || typeof session.id !== "string"
    || !Number.isSafeInteger(session.amount_total)
    || session.amount_total < 0
    || typeof session.currency !== "string"
    || !/^[a-z]{3}$/i.test(session.currency)) {
    throw new Error("Os dados de identificação ou pagamento do checkout são inválidos.");
  }

  const siteConfig = getSiteConfig(session.metadata.site_origin, env);
  if (!siteConfig
    || siteConfig.projectId !== projectId
    || !siteConfig.stripeKey) {
    throw new Error("O checkout não corresponde a um site configurado.");
  }

  const items = await getStripeLineItems(session.id, siteConfig.stripeKey);
  if (items.length === 0) {
    throw new Error("O checkout pago não contém itens.");
  }

  const createdAt = new Date(Number(session.created) * 1000).toISOString();
  await env.x2scale_orders.prepare(
    `INSERT INTO orders (
       order_id, uid, firebase_project_id, status, currency, total, items_json,
       payment_intent_id, created_at, updated_at
     ) VALUES (?1, ?2, ?3, 'paid', ?4, ?5, ?6, ?7, ?8, ?9)
     ON CONFLICT(order_id) DO UPDATE SET
       status = excluded.status,
       currency = excluded.currency,
       total = excluded.total,
       items_json = excluded.items_json,
       payment_intent_id = excluded.payment_intent_id,
       updated_at = excluded.updated_at
     WHERE orders.uid = excluded.uid
       AND orders.firebase_project_id = excluded.firebase_project_id`
  ).bind(
    session.id,
    uid,
    projectId,
    session.currency.toUpperCase(),
    session.amount_total,
    JSON.stringify(items),
    typeof session.payment_intent === "string" ? session.payment_intent : null,
    createdAt,
    new Date().toISOString()
  ).run();
}

async function handleStripeWebhook(request, env) {
  const signature = request.headers.get("Stripe-Signature");
  const payload = await request.text();
  if (!await verifyStripeSignature(payload, signature, env.STRIPE_WEBHOOK_SECRET)) {
    return Response.json({ error: "Assinatura Stripe inválida." }, { status: 400 });
  }

  let event;
  try {
    event = JSON.parse(payload);
  } catch {
    return Response.json({ error: "Evento Stripe inválido." }, { status: 400 });
  }

  const sessionEvents = [
    "checkout.session.completed",
    "checkout.session.async_payment_succeeded",
  ];
  if (!sessionEvents.includes(event.type)) {
    return Response.json({ received: true });
  }

  const session = event.data && event.data.object;
  if (!session || session.payment_status !== "paid") {
    return Response.json({ received: true, skipped: true });
  }

  if (!env.x2scale_orders) {
    console.error("Binding D1 x2scale_orders não configurada.");
    return Response.json({ error: "Base de dados indisponível." }, { status: 500 });
  }

  try {
    await savePaidOrder(session, env);
    return Response.json({ received: true });
  } catch (error) {
    console.error("Erro ao guardar pedido pago:", error);
    return Response.json({ error: "Não foi possível guardar o pedido." }, { status: 500 });
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/stripe-webhook") {
      if (request.method !== "POST") {
        return new Response("Method not allowed", { status: 405 });
      }
      return handleStripeWebhook(request, env);
    }

    const origin = request.headers.get("Origin");
    const isLocalProductRequest = [
      "/products",
      "/admin/status",
      "/admin/product-ids",
      "/admin/products",
      "/admin/product-images",
    ].includes(url.pathname)
      || /^\/admin\/products\/[^/]+$/.test(url.pathname);
    const isLocalOrdersRequest = url.pathname === "/orders"
      && origin === "http://localhost:5501";
    const isLocalAdminRequest = isLocalProductRequest
      && origin === "http://localhost:5501";
    const siteConfig = getSiteConfig(origin, env)
      || (isLocalOrdersRequest || isLocalAdminRequest
        ? getSiteConfig("https://vazerk.com", env)
        : null);
    if (!siteConfig) {
      return Response.json({ error: "Site não autorizado." }, { status: 403 });
    }

    const corsHeaders = getCorsHeaders(origin);
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    if (url.pathname === "/orders" && request.method === "GET") {
      const authorization = await authorizeUser(request, siteConfig);
      if (authorization.response) {
        return jsonResponse(
          await authorization.response.json(),
          authorization.response.status,
          corsHeaders
        );
      }
      return handleGetOrders(env, siteConfig, authorization.user, corsHeaders);
    }

    if (url.pathname === "/products" && request.method === "GET") {
      return handleGetProducts(env, siteConfig, corsHeaders);
    }

    if (url.pathname === "/admin/status" && request.method === "GET") {
      const authorization = await authorizeAdmin(request, siteConfig, env, corsHeaders);
      if (authorization.response) {
        return authorization.response;
      }
      return jsonResponse({ isAdmin: true }, 200, corsHeaders);
    }

    if (url.pathname === "/admin/product-ids" && request.method === "POST") {
      const authorization = await authorizeAdmin(request, siteConfig, env, corsHeaders);
      if (authorization.response) {
        return authorization.response;
      }
      return handleReserveProductId(env, siteConfig, corsHeaders);
    }

    if (url.pathname === "/admin/product-images" && request.method === "POST") {
      const authorization = await authorizeAdmin(request, siteConfig, env, corsHeaders);
      if (authorization.response) {
        return authorization.response;
      }
      return handleUploadProductImage(request, env, siteConfig, corsHeaders);
    }

    if (url.pathname === "/admin/products" && request.method === "POST") {
      const authorization = await authorizeAdmin(request, siteConfig, env, corsHeaders);
      if (authorization.response) {
        return authorization.response;
      }
      return handleSaveProduct(request, env, siteConfig, corsHeaders, null);
    }

    const productIdMatch = url.pathname.match(/^\/admin\/products\/([^/]+)$/);
    if (productIdMatch && (request.method === "PUT" || request.method === "DELETE")) {
      const authorization = await authorizeAdmin(request, siteConfig, env, corsHeaders);
      if (authorization.response) {
        return authorization.response;
      }
      let productId;
      try {
        productId = decodeURIComponent(productIdMatch[1]);
      } catch {
        return jsonResponse({ error: "ID de produto inválido." }, 400, corsHeaders);
      }
      if (request.method === "DELETE") {
        return handleDeleteProduct(env, siteConfig, corsHeaders, productId);
      }
      return handleSaveProduct(request, env, siteConfig, corsHeaders, productId);
    }

    if (url.pathname === "/" && request.method === "POST") {
      const authorization = await authorizeUser(request, siteConfig);
      if (authorization.response) {
        return jsonResponse(
          await authorization.response.json(),
          authorization.response.status,
          corsHeaders
        );
      }
      return handleCreateCheckout(
        request,
        env,
        origin,
        siteConfig,
        authorization.user,
        corsHeaders
      );
    }

    return new Response("Method not allowed", { status: 405, headers: corsHeaders });
  },
};
