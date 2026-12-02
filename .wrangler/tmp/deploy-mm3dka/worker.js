var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// worker.js
var jwksCache = null;
var jwksCacheExpiry = 0;
var EUROPEAN_COUNTRIES = [
  "AL",
  "AD",
  "AT",
  "BE",
  "BA",
  "BG",
  "BY",
  "CH",
  "CY",
  "CZ",
  "DE",
  "DK",
  "EE",
  "ES",
  "FI",
  "FR",
  "GB",
  "GR",
  "HR",
  "HU",
  "IE",
  "IS",
  "IT",
  "LI",
  "LT",
  "LU",
  "LV",
  "MC",
  "MD",
  "ME",
  "MK",
  "MT",
  "NL",
  "NO",
  "PL",
  "PT",
  "RO",
  "RS",
  "SE",
  "SI",
  "SK",
  "SM",
  "UA"
];
var GITHUB_REPOSITORY = "tiagorafael404/vazerk";
var GITHUB_BRANCH = "main";
var MAX_PRODUCT_IMAGE_SIZE = 10 * 1024 * 1024;
async function getGoogleJwks() {
  const now = Date.now();
  if (jwksCache && now < jwksCacheExpiry) {
    return jwksCache;
  }
  const response = await fetch(
    "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"
  );
  if (!response.ok) {
    throw new Error("N\xE3o foi poss\xEDvel carregar as chaves p\xFAblicas do Firebase.");
  }
  jwksCache = await response.json();
  jwksCacheExpiry = now + 36e5;
  return jwksCache;
}
__name(getGoogleJwks, "getGoogleJwks");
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
__name(base64UrlToUint8Array, "base64UrlToUint8Array");
function base64UrlDecode(value) {
  return new TextDecoder().decode(base64UrlToUint8Array(value));
}
__name(base64UrlDecode, "base64UrlDecode");
async function verifyFirebaseToken(idToken, projectId) {
  const parts = idToken.split(".");
  if (parts.length !== 3) {
    throw new Error("Formato de token inv\xE1lido.");
  }
  const header = JSON.parse(base64UrlDecode(parts[0]));
  const payload = JSON.parse(base64UrlDecode(parts[1]));
  if (header.alg !== "RS256" || typeof header.kid !== "string") {
    throw new Error("Cabe\xE7alho de token inv\xE1lido.");
  }
  const jwks = await getGoogleJwks();
  const key = jwks.keys.find((candidate) => candidate.kid === header.kid);
  if (!key) {
    jwksCacheExpiry = 0;
    throw new Error("Chave p\xFAblica do token n\xE3o encontrada.");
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
    throw new Error("Assinatura do token inv\xE1lida.");
  }
  const now = Math.floor(Date.now() / 1e3);
  if (payload.aud !== projectId || payload.iss !== `https://securetoken.google.com/${projectId}` || typeof payload.sub !== "string" || payload.sub.length === 0 || typeof payload.exp !== "number" || payload.exp <= now || typeof payload.iat !== "number" || payload.iat > now + 60) {
    throw new Error("Claims do token Firebase inv\xE1lidas.");
  }
  return payload;
}
__name(verifyFirebaseToken, "verifyFirebaseToken");
function converterPreco(priceString) {
  const cleaned = String(priceString).replace(/[^0-9,]/g, "");
  const value = Number.parseFloat(cleaned.replace(",", "."));
  if (!Number.isFinite(value)) {
    throw new Error(`Pre\xE7o inv\xE1lido: ${priceString}`);
  }
  return Math.round(value * 100);
}
__name(converterPreco, "converterPreco");
async function authorizeAdmin(request, siteConfig, env, corsHeaders) {
  const authorization = await authorizeUser(request, siteConfig);
  if (authorization.response) {
    return {
      response: jsonResponse(
        await authorization.response.json(),
        authorization.response.status,
        corsHeaders
      )
    };
  }
  const adminUids = String(env.ADMIN_UIDS || "").split(/[,\s]+/).filter(Boolean);
  if (adminUids.length === 0) {
    return {
      response: jsonResponse({ error: "A lista de administradores n\xE3o est\xE1 configurada." }, 503, corsHeaders)
    };
  }
  if (!adminUids.includes(authorization.user.sub)) {
    return {
      response: jsonResponse({ error: "N\xE3o tens permiss\xE3o para gerir produtos." }, 403, corsHeaders)
    };
  }
  return { user: authorization.user };
}
__name(authorizeAdmin, "authorizeAdmin");
async function getProducts(env, siteOrigin) {
  if (!env.x2scale_orders) {
    throw new Error("Base de dados de produtos n\xE3o configurada.");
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
__name(getProducts, "getProducts");
function isValidProductPrice(value) {
  return typeof value === "string" && /^\d+(?:[,.]\d{1,2})?\s*€?$/.test(value.trim());
}
__name(isValidProductPrice, "isValidProductPrice");
function isValidProductId(value) {
  return typeof value === "string" && value.length > 0 && value.length <= 128 && /^[A-Za-z0-9_-]+$/.test(value);
}
__name(isValidProductId, "isValidProductId");
function normalizeProduct(data, productId) {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("Os dados do produto s\xE3o inv\xE1lidos.");
  }
  if (typeof data.name !== "string" || !data.name.trim() || data.name.length > 160) {
    throw new Error("O nome do produto \xE9 obrigat\xF3rio e deve ter at\xE9 160 caracteres.");
  }
  if (!isValidProductPrice(data.price)) {
    throw new Error("O pre\xE7o deve ser v\xE1lido, por exemplo 19,99\u20AC.");
  }
  if (data.category != null && (typeof data.category !== "string" || data.category.length > 100)) {
    throw new Error("A categoria deve ter at\xE9 100 caracteres.");
  }
  if (data.description != null && (typeof data.description !== "string" || data.description.length > 1e4)) {
    throw new Error("A descri\xE7\xE3o deve ter at\xE9 10000 caracteres.");
  }
  const product = {
    id: productId,
    url: `item.html?item=${encodeURIComponent(productId)}`,
    name: data.name.trim(),
    price: data.price.trim(),
    description: typeof data.description === "string" ? data.description : ""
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
    if (typeof value !== "string" || value.length > 2048 || value.startsWith("//") || !/^https?:\/\//i.test(value) && value.includes(":")) {
      throw new Error(`O caminho de ${key} n\xE3o \xE9 v\xE1lido.`);
    }
    product[key] = value;
  }
  if (!product.image) {
    throw new Error("Adiciona pelo menos uma imagem ao produto.");
  }
  if (data.select != null) {
    if (typeof data.select !== "object" || Array.isArray(data.select)) {
      throw new Error("As op\xE7\xF5es do produto s\xE3o inv\xE1lidas.");
    }
    const label = typeof data.select.label === "string" ? data.select.label.trim() : "";
    const options = data.select.options;
    if (!label || label.length > 100 || !Array.isArray(options) || options.length === 0 || options.length > 100) {
      throw new Error("Indica um r\xF3tulo e pelo menos uma op\xE7\xE3o para o produto.");
    }
    const usedIds = /* @__PURE__ */ new Set();
    product.select = {
      label,
      options: options.map((option, index) => {
        if (!option || typeof option !== "object" || typeof option.name !== "string" || !option.name.trim() || option.name.length > 100) {
          throw new Error(`O nome da op\xE7\xE3o ${index + 1} \xE9 inv\xE1lido.`);
        }
        const optionId = option.id == null || option.id === "" ? String(index + 1) : String(option.id);
        if (usedIds.has(optionId)) {
          throw new Error("Os IDs das op\xE7\xF5es devem ser \xFAnicos.");
        }
        usedIds.add(optionId);
        const normalizedOption = { id: optionId, name: option.name.trim() };
        if (option.price != null && option.price !== "") {
          const optionPrice = String(option.price).trim();
          if (!isValidProductPrice(optionPrice)) {
            throw new Error(`O pre\xE7o da op\xE7\xE3o ${index + 1} n\xE3o \xE9 v\xE1lido.`);
          }
          normalizedOption.price = optionPrice;
        }
        return normalizedOption;
      })
    };
  }
  return product;
}
__name(normalizeProduct, "normalizeProduct");
async function handleSaveProduct(request, env, siteConfig, corsHeaders, productId) {
  if (!env.x2scale_orders) {
    return jsonResponse({ error: "Base de dados de produtos n\xE3o configurada." }, 503, corsHeaders);
  }
  let data;
  try {
    data = await request.json();
  } catch (error) {
    return jsonResponse({ error: "JSON inv\xE1lido." }, 400, corsHeaders);
  }
  const isNewProduct = !productId;
  if (isNewProduct) {
    const requestedId = data && data.id;
    if (requestedId == null) {
      productId = crypto.randomUUID();
    } else if (!isValidProductId(requestedId)) {
      return jsonResponse({ error: "ID de produto inv\xE1lido." }, 400, corsHeaders);
    } else {
      productId = requestedId;
      const existing = await env.x2scale_orders.prepare(
        "SELECT product_id FROM products WHERE site_origin = ?1 AND product_id = ?2"
      ).bind(siteConfig.siteOrigin, productId).first();
      if (existing) {
        return jsonResponse({ error: "J\xE1 existe um produto com este ID." }, 409, corsHeaders);
      }
    }
  } else {
    const existing = await env.x2scale_orders.prepare(
      "SELECT product_id FROM products WHERE site_origin = ?1 AND product_id = ?2"
    ).bind(siteConfig.siteOrigin, productId).first();
    if (!existing) {
      return jsonResponse({ error: "Produto n\xE3o encontrado." }, 404, corsHeaders);
    }
  }
  let product;
  try {
    product = normalizeProduct(data, productId);
  } catch (error) {
    return jsonResponse({ error: error.message || "Dados do produto inv\xE1lidos." }, 400, corsHeaders);
  }
  try {
    const saveStatement = isNewProduct ? `INSERT INTO products (site_origin, product_id, product_json, updated_at)
         VALUES (?1, ?2, ?3, ?4)` : `INSERT INTO products (site_origin, product_id, product_json, updated_at)
         VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(site_origin, product_id) DO UPDATE SET
           product_json = excluded.product_json,
           updated_at = excluded.updated_at`;
    await env.x2scale_orders.prepare(saveStatement).bind(
      siteConfig.siteOrigin,
      productId,
      JSON.stringify(product),
      (/* @__PURE__ */ new Date()).toISOString()
    ).run();
    return jsonResponse({ product }, isNewProduct ? 201 : 200, corsHeaders);
  } catch (error) {
    if (isNewProduct && /UNIQUE constraint failed/.test(String(error.message))) {
      return jsonResponse({ error: "J\xE1 existe um produto com este ID." }, 409, corsHeaders);
    }
    console.error("Erro ao guardar produto:", error);
    return jsonResponse({ error: "N\xE3o foi poss\xEDvel guardar o produto." }, 500, corsHeaders);
  }
}
__name(handleSaveProduct, "handleSaveProduct");
function getGitHubHeaders(token) {
  return {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "User-Agent": "vazerk-worker",
    "X-GitHub-Api-Version": "2022-11-28"
  };
}
__name(getGitHubHeaders, "getGitHubHeaders");
async function reserveProductImageNumber(env, productId) {
  const sequenceKey = `github-product-images:${productId}`;
  const current = await env.x2scale_orders.prepare(
    "SELECT last_number FROM product_image_sequence WHERE sequence_key = ?1"
  ).bind(sequenceKey).first();
  const nextCandidate = current ? Number(current.last_number) + 1 : 1;
  if (!Number.isSafeInteger(nextCandidate) || nextCandidate < 1) {
    throw new Error("O pr\xF3ximo n\xFAmero de imagem n\xE3o \xE9 v\xE1lido.");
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
    (/* @__PURE__ */ new Date()).toISOString()
  ).first();
  const number = reserved && Number(reserved.last_number);
  if (!Number.isSafeInteger(number) || number < 1) {
    throw new Error("N\xE3o foi poss\xEDvel reservar um n\xFAmero para a imagem.");
  }
  return number;
}
__name(reserveProductImageNumber, "reserveProductImageNumber");
function getProductImageExtension(mimeType) {
  const extensions = {
    "image/gif": "gif",
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp"
  };
  return extensions[mimeType] || null;
}
__name(getProductImageExtension, "getProductImageExtension");
function hasValidImageSignature(bytes, mimeType) {
  const matches = /* @__PURE__ */ __name((offset, values) => values.every((value, index) => bytes[offset + index] === value), "matches");
  if (mimeType === "image/png") {
    return bytes.length >= 8 && matches(0, [137, 80, 78, 71, 13, 10, 26, 10]);
  }
  if (mimeType === "image/jpeg") {
    return bytes.length >= 3 && matches(0, [255, 216, 255]);
  }
  if (mimeType === "image/gif") {
    return bytes.length >= 6 && String.fromCharCode(...bytes.subarray(0, 6)).match(/^GIF8[79]a$/) !== null;
  }
  if (mimeType === "image/webp") {
    return bytes.length >= 12 && String.fromCharCode(...bytes.subarray(0, 4)) === "RIFF" && String.fromCharCode(...bytes.subarray(8, 12)) === "WEBP";
  }
  return false;
}
__name(hasValidImageSignature, "hasValidImageSignature");
function imageBytesToBase64(bytes) {
  const chunks = [];
  const chunkSize = 32768;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + chunkSize)));
  }
  return btoa(chunks.join(""));
}
__name(imageBytesToBase64, "imageBytesToBase64");
async function handleUploadProductImage(request, env, siteConfig, corsHeaders) {
  if (siteConfig.siteOrigin !== "https://vazerk.com") {
    return jsonResponse({ error: "O envio de imagens est\xE1 dispon\xEDvel apenas para Vazerk." }, 403, corsHeaders);
  }
  if (!env.x2scale_orders) {
    return jsonResponse({ error: "Base de dados de produtos n\xE3o configurada." }, 503, corsHeaders);
  }
  if (!env.GITHUB_TOKEN) {
    return jsonResponse({ error: "O segredo GITHUB_TOKEN n\xE3o est\xE1 configurado no Worker." }, 503, corsHeaders);
  }
  if (!(request.headers.get("Content-Type") || "").toLowerCase().startsWith("multipart/form-data")) {
    return jsonResponse({ error: "Envia a imagem como formul\xE1rio multipart." }, 400, corsHeaders);
  }
  let formData;
  try {
    formData = await request.formData();
  } catch (error) {
    return jsonResponse({ error: "N\xE3o foi poss\xEDvel ler o ficheiro enviado." }, 400, corsHeaders);
  }
  const file = formData.get("image");
  if (!file || typeof file.arrayBuffer !== "function" || !Number.isSafeInteger(file.size)) {
    return jsonResponse({ error: "Seleciona um ficheiro de imagem v\xE1lido." }, 400, corsHeaders);
  }
  if (file.size < 1 || file.size > MAX_PRODUCT_IMAGE_SIZE) {
    return jsonResponse({ error: "A imagem deve ter entre 1 byte e 10 MB." }, 400, corsHeaders);
  }
  const productId = formData.get("productId");
  if (!isValidProductId(productId)) {
    return jsonResponse({ error: "ID de produto inv\xE1lido." }, 400, corsHeaders);
  }
  const mimeType = String(file.type || "").toLowerCase();
  const extension = getProductImageExtension(mimeType);
  if (!extension) {
    return jsonResponse({ error: "Formato n\xE3o suportado. Usa JPEG, PNG, WebP ou GIF." }, 400, corsHeaders);
  }
  let bytes;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch (error) {
    return jsonResponse({ error: "N\xE3o foi poss\xEDvel ler o ficheiro de imagem." }, 400, corsHeaders);
  }
  if (!hasValidImageSignature(bytes, mimeType)) {
    return jsonResponse({ error: "O conte\xFAdo do ficheiro n\xE3o corresponde ao formato de imagem indicado." }, 400, corsHeaders);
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
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            message: `Add image ${filename} for product ${productId}`,
            content: imageBytesToBase64(bytes),
            branch: GITHUB_BRANCH
          })
        }
      );
      if (response.ok) {
        return jsonResponse({ path: imagePath }, 201, corsHeaders);
      }
      if (response.status === 409 || response.status === 422) {
        continue;
      }
      console.error("Erro do GitHub ao guardar imagem:", response.status, await response.text());
      if (response.status === 401 || response.status === 403) {
        return jsonResponse({
          error: "O GitHub recusou o acesso. Verifica as permiss\xF5es do segredo GITHUB_TOKEN."
        }, 502, corsHeaders);
      }
      return jsonResponse({
        error: `O GitHub n\xE3o conseguiu guardar a imagem (HTTP ${response.status}).`
      }, 502, corsHeaders);
    }
    return jsonResponse({
      error: "N\xE3o foi poss\xEDvel encontrar um nome de imagem livre. Tenta novamente."
    }, 409, corsHeaders);
  } catch (error) {
    console.error("Erro ao reservar ou enviar imagem para o GitHub:", error);
    return jsonResponse({
      error: "N\xE3o foi poss\xEDvel enviar a imagem. Confirma a migra\xE7\xE3o D1 e o acesso ao GitHub."
    }, 500, corsHeaders);
  }
}
__name(handleUploadProductImage, "handleUploadProductImage");
function getSiteConfig(origin, env) {
  const sites = {
    "https://vazerk.com": {
      stripeKey: env.vazerk,
      projectId: env.FIREBASE_PROJECT_ID,
      siteOrigin: "https://vazerk.com"
    },
    "https://rafapage.com": {
      stripeKey: env.rafapage,
      projectId: env.FIREBASE_PROJECT_ID_2,
      siteOrigin: "https://rafapage.com"
    }
  };
  return sites[origin] || null;
}
__name(getSiteConfig, "getSiteConfig");
function getCorsHeaders(origin) {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Cache-Control": "no-store",
    "Vary": "Origin"
  };
}
__name(getCorsHeaders, "getCorsHeaders");
function jsonResponse(data, status, corsHeaders) {
  return Response.json(data, { status, headers: corsHeaders });
}
__name(jsonResponse, "jsonResponse");
async function authorizeUser(request, siteConfig) {
  const authHeader = request.headers.get("Authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return { response: jsonResponse({ error: "Autentica\xE7\xE3o necess\xE1ria." }, 401) };
  }
  if (!siteConfig.projectId) {
    return { response: jsonResponse({ error: "Projeto Firebase n\xE3o configurado." }, 500) };
  }
  try {
    const user = await verifyFirebaseToken(authHeader.slice(7), siteConfig.projectId);
    return { user };
  } catch (error) {
    return {
      response: jsonResponse({ error: "Token Firebase inv\xE1lido." }, 401)
    };
  }
}
__name(authorizeUser, "authorizeUser");
async function handleCreateCheckout(request, env, origin, siteConfig, user, corsHeaders) {
  if (!siteConfig.stripeKey) {
    return jsonResponse({ error: "Chave Stripe n\xE3o configurada." }, 500, corsHeaders);
  }
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "JSON inv\xE1lido." }, 400, corsHeaders);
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
      throw new Error("Base de dados de produtos n\xE3o configurada.");
    }
    catalog = await getProducts(env, siteConfig.siteOrigin);
    if (catalog.length === 0 && siteConfig.siteOrigin !== "https://vazerk.com") {
      const itemsResponse = await fetch(`${origin}/items.json`);
      if (!itemsResponse.ok) {
        throw new Error("Erro ao carregar produtos est\xE1ticos.");
      }
      catalog = await itemsResponse.json();
    }
  } catch (error) {
    console.error("Erro ao carregar cat\xE1logo para checkout:", error);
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
      return jsonResponse({ error: `Produto n\xE3o encontrado: ${productId}` }, 404, corsHeaders);
    }
    const quantity = item.quantity != null ? Number(item.quantity) : 1;
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) {
      return jsonResponse({
        error: `Quantidade inv\xE1lida (${quantity}) para o produto ${productId}`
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
          error: `Op\xE7\xE3o n\xE3o encontrada: ${optionId} no produto ${productId}`
        }, 404, corsHeaders);
      }
      name = `${product.name} \u2014 ${option.name || option.nome || optionId}`;
      const optionPrice = option.price != null ? option.price : option.preco != null ? option.preco : product.price;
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
      productId: String(productId)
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
    "metadata[site_origin]": origin
  });
  lineItems.forEach((lineItem, index) => {
    params.append(`line_items[${index}][quantity]`, lineItem.quantity);
    params.append(`line_items[${index}][price_data][currency]`, "eur");
    params.append(`line_items[${index}][price_data][unit_amount]`, lineItem.unitAmount);
    params.append(`line_items[${index}][price_data][product_data][name]`, lineItem.name);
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
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: params
  });
  const session = await stripeResponse.json();
  if (!stripeResponse.ok || typeof session.url !== "string") {
    console.error("Erro Stripe ao criar checkout:", session);
    return jsonResponse({ error: "N\xE3o foi poss\xEDvel criar o checkout." }, 502, corsHeaders);
  }
  return jsonResponse({ url: session.url }, 200, corsHeaders);
}
__name(handleCreateCheckout, "handleCreateCheckout");
async function handleGetOrders(env, siteConfig, user, corsHeaders) {
  if (!env.x2scale_orders) {
    return jsonResponse({ error: "Base de dados de pedidos n\xE3o configurada." }, 500, corsHeaders);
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
      items: JSON.parse(row.items_json)
    }));
    return jsonResponse({ orders }, 200, corsHeaders);
  } catch (error) {
    console.error("Erro ao consultar pedidos:", error);
    return jsonResponse({ error: "N\xE3o foi poss\xEDvel carregar os pedidos." }, 500, corsHeaders);
  }
}
__name(handleGetOrders, "handleGetOrders");
async function handleGetProducts(env, siteConfig, corsHeaders) {
  try {
    const products = await getProducts(env, siteConfig.siteOrigin);
    return jsonResponse({ products }, 200, corsHeaders);
  } catch (error) {
    console.error("Erro ao consultar produtos:", error);
    return jsonResponse({ error: "N\xE3o foi poss\xEDvel carregar os produtos." }, 500, corsHeaders);
  }
}
__name(handleGetProducts, "handleGetProducts");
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
__name(hexToUint8Array, "hexToUint8Array");
async function verifyStripeSignature(payload, signatureHeader, secret) {
  if (!secret || !signatureHeader) {
    return false;
  }
  const values = signatureHeader.split(",").reduce((result, part) => {
    const separator = part.indexOf("=");
    if (separator > 0) {
      const key2 = part.slice(0, separator);
      (result[key2] || (result[key2] = [])).push(part.slice(separator + 1));
    }
    return result;
  }, {});
  const timestamp = Number(values.t && values.t[0]);
  if (!Number.isInteger(timestamp) || Math.abs(Date.now() / 1e3 - timestamp) > 300) {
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
__name(verifyStripeSignature, "verifyStripeSignature");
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
      headers: { Authorization: `Bearer ${stripeKey}` }
    });
    const data = await response.json();
    if (!response.ok || !Array.isArray(data.data)) {
      throw new Error("N\xE3o foi poss\xEDvel obter os itens do checkout no Stripe.");
    }
    data.data.forEach((lineItem) => {
      const quantity = Number(lineItem.quantity);
      const unitAmount = lineItem.price && lineItem.price.unit_amount;
      const product = lineItem.price && lineItem.price.product;
      const productId = product && typeof product === "object" && product.metadata && product.metadata.productId;
      const fallbackUnitAmount = quantity > 0 ? Math.round(Number(lineItem.amount_subtotal) / quantity) : NaN;
      const amount = Number.isSafeInteger(unitAmount) ? unitAmount : fallbackUnitAmount;
      const productName = product && typeof product === "object" && product.name;
      const description = typeof lineItem.description === "string" && !lineItem.description.startsWith("http") ? lineItem.description : null;
      if (!Number.isInteger(quantity) || quantity < 1 || !Number.isSafeInteger(amount) || amount < 0 || !(typeof productName === "string" || description)) {
        throw new Error("Os itens do checkout Stripe s\xE3o inv\xE1lidos.");
      }
      items.push({
        name: productName || description,
        quantity,
        unitAmount: amount,
        productId: typeof productId === "string" ? productId : null
      });
    });
    if (!data.has_more || data.data.length === 0) {
      break;
    }
    startingAfter = data.data[data.data.length - 1].id;
  }
  return items;
}
__name(getStripeLineItems, "getStripeLineItems");
async function savePaidOrder(session, env) {
  const uid = session.metadata && session.metadata.uid;
  const projectId = session.metadata && session.metadata.firebase_project_id;
  if (typeof uid !== "string" || !uid || typeof projectId !== "string" || !projectId || typeof session.id !== "string" || !Number.isSafeInteger(session.amount_total) || session.amount_total < 0 || typeof session.currency !== "string" || !/^[a-z]{3}$/i.test(session.currency)) {
    throw new Error("Os dados de identifica\xE7\xE3o ou pagamento do checkout s\xE3o inv\xE1lidos.");
  }
  const siteConfig = getSiteConfig(session.metadata.site_origin, env);
  if (!siteConfig || siteConfig.projectId !== projectId || !siteConfig.stripeKey) {
    throw new Error("O checkout n\xE3o corresponde a um site configurado.");
  }
  const items = await getStripeLineItems(session.id, siteConfig.stripeKey);
  if (items.length === 0) {
    throw new Error("O checkout pago n\xE3o cont\xE9m itens.");
  }
  const createdAt = new Date(Number(session.created) * 1e3).toISOString();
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
    (/* @__PURE__ */ new Date()).toISOString()
  ).run();
}
__name(savePaidOrder, "savePaidOrder");
async function handleStripeWebhook(request, env) {
  const signature = request.headers.get("Stripe-Signature");
  const payload = await request.text();
  if (!await verifyStripeSignature(payload, signature, env.STRIPE_WEBHOOK_SECRET)) {
    return Response.json({ error: "Assinatura Stripe inv\xE1lida." }, { status: 400 });
  }
  let event;
  try {
    event = JSON.parse(payload);
  } catch {
    return Response.json({ error: "Evento Stripe inv\xE1lido." }, { status: 400 });
  }
  const sessionEvents = [
    "checkout.session.completed",
    "checkout.session.async_payment_succeeded"
  ];
  if (!sessionEvents.includes(event.type)) {
    return Response.json({ received: true });
  }
  const session = event.data && event.data.object;
  if (!session || session.payment_status !== "paid") {
    return Response.json({ received: true, skipped: true });
  }
  if (!env.x2scale_orders) {
    console.error("Binding D1 x2scale_orders n\xE3o configurada.");
    return Response.json({ error: "Base de dados indispon\xEDvel." }, { status: 500 });
  }
  try {
    await savePaidOrder(session, env);
    return Response.json({ received: true });
  } catch (error) {
    console.error("Erro ao guardar pedido pago:", error);
    return Response.json({ error: "N\xE3o foi poss\xEDvel guardar o pedido." }, { status: 500 });
  }
}
__name(handleStripeWebhook, "handleStripeWebhook");
var worker_default = {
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
      "/admin/products",
      "/admin/product-images"
    ].includes(url.pathname) || /^\/admin\/products\/[^/]+$/.test(url.pathname);
    const isLocalOrdersRequest = url.pathname === "/orders" && origin === "http://localhost:5501";
    const isLocalAdminRequest = isLocalProductRequest && origin === "http://localhost:5501";
    const siteConfig = getSiteConfig(origin, env) || (isLocalOrdersRequest || isLocalAdminRequest ? getSiteConfig("https://vazerk.com", env) : null);
    if (!siteConfig) {
      return Response.json({ error: "Site n\xE3o autorizado." }, { status: 403 });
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
    if (productIdMatch && request.method === "PUT") {
      const authorization = await authorizeAdmin(request, siteConfig, env, corsHeaders);
      if (authorization.response) {
        return authorization.response;
      }
      let productId;
      try {
        productId = decodeURIComponent(productIdMatch[1]);
      } catch {
        return jsonResponse({ error: "ID de produto inv\xE1lido." }, 400, corsHeaders);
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
  }
};
export {
  worker_default as default
};
//# sourceMappingURL=worker.js.map
