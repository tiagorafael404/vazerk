(function () {
    var endpoint = "https://x2scale.tiagorgc2002.workers.dev";

    async function getIdToken() {
        var auth = window.VazerkFirebaseAuth
            || (window.firebase && window.firebase.apps.length ? window.firebase.auth() : null);
        var user = auth && auth.currentUser;
        if (!user) {
            throw new Error("Inicia sessão antes de gerir produtos.");
        }
        return user.getIdToken();
    }

    async function readResponse(response) {
        var contentType = response.headers.get("Content-Type") || "";
        var data = null;
        if (contentType.toLowerCase().includes("application/json")) {
            try {
                data = await response.json();
            } catch (error) {
                throw new Error("O serviço de produtos devolveu JSON inválido (HTTP " + response.status + ").");
            }
        } else {
            var message = await response.text();
            if (!response.ok) {
                throw new Error("O serviço de produtos respondeu com HTTP " + response.status
                    + (message ? ": " + message : "."));
            }
            throw new Error("O serviço de produtos devolveu uma resposta não JSON (HTTP " + response.status + ").");
        }
        if (!response.ok) {
            throw new Error(data.error || "Não foi possível concluir a operação.");
        }
        return data;
    }

    async function getProducts() {
        var response = await fetch(endpoint + "/products");
        var data = await readResponse(response);
        if (!Array.isArray(data.products)) {
            throw new Error("O serviço de produtos devolveu uma lista inválida.");
        }
        return data.products;
    }

    async function reserveProductId() {
        var token = await getIdToken();
        var response = await fetch(endpoint + "/admin/product-ids", {
            method: "POST",
            headers: {
                Authorization: "Bearer " + token,
            },
        });
        var data = await readResponse(response);
        if (typeof data.productId !== "string"
            || !/^\d{2,}$/.test(data.productId)
            || !Number.isSafeInteger(Number(data.productId))) {
            throw new Error("O serviço devolveu um ID de produto inválido.");
        }
        return data.productId;
    }

    async function saveProduct(productId, product) {
        var token = await getIdToken();

        var isNewProduct = productId === null || productId === undefined;
        var url = endpoint + "/admin/products";
        var method = "POST";
        if (!isNewProduct) {
            url += "/" + encodeURIComponent(productId);
            method = "PUT";
        }

        var response = await fetch(url, {
            method: method,
            headers: {
                Authorization: "Bearer " + token,
                "Content-Type": "application/json",
            },
            body: JSON.stringify(product),
        });
        return readResponse(response);
    }

    async function deleteProduct(productId) {
        var token = await getIdToken();
        var response = await fetch(endpoint + "/admin/products/" + encodeURIComponent(productId), {
            method: "DELETE",
            headers: {
                Authorization: "Bearer " + token,
            },
        });
        var data = await readResponse(response);
        if (data.deleted !== true || String(data.productId) !== String(productId)) {
            throw new Error("O serviço não confirmou a eliminação do produto.");
        }
        return data;
    }

    async function uploadProductImage(file, productId, imageNumber, previousPath) {
        var token = await getIdToken();
        var formData = new FormData();
        formData.append("image", file, file.name);
        formData.append("productId", productId);
        if (imageNumber) {
            formData.append("imageNumber", String(imageNumber));
        }
        if (imageNumber && previousPath) {
            var normalizedPreviousPath = previousPath.replace(/^\/+/, "");
            var productImagePathPattern = new RegExp(
                "^p/" + productId + "/\\d{2,}\\.(?:jpg|png|webp|gif)$"
            );
            if (productImagePathPattern.test(normalizedPreviousPath)) {
                formData.append("previousPath", normalizedPreviousPath);
            }
        }

        var response = await fetch(endpoint + "/admin/product-images", {
            method: "POST",
            headers: {
                Authorization: "Bearer " + token,
            },
            body: formData,
        });
        var data = await readResponse(response);
        if (typeof data.path !== "string"
            || !/^p\/[A-Za-z0-9_-]+\/\d{2,}\.(?:jpg|png|webp|gif)$/.test(data.path)
            || !Array.isArray(data.cleanupPaths)
            || data.cleanupPaths.some(function (path) {
                return typeof path !== "string"
                    || !new RegExp(
                        "^p/" + productId + "/\\d{2,}\\.(?:jpg|png|webp|gif)$"
                    ).test(path);
            })) {
            throw new Error("O serviço devolveu dados de imagem inválidos.");
        }
        return data;
    }

    window.VazerkProductsApi = {
        getProducts: getProducts,
        reserveProductId: reserveProductId,
        saveProduct: saveProduct,
        deleteProduct: deleteProduct,
        uploadProductImage: uploadProductImage,
    };
})();
