(function () {
    var params = new URLSearchParams(window.location.search);
    var itemId = params.get("item");
    var form = document.getElementById("item-edit-form");
    var loading = document.getElementById("edit-loading");
    var errorMessage = document.getElementById("edit-error");
    var imageList = document.getElementById("image-list");
    var imageTemplate = document.getElementById("image-row-template");
    var imageAddButton = document.getElementById("add-image");
    var optionsToggle = document.getElementById("has-item-options");
    var optionFields = document.getElementById("option-fields");
    var optionList = document.getElementById("option-list");
    var optionTemplate = document.getElementById("option-row-template");
    var maxImages = 4;
    var maxImageSize = 10 * 1024 * 1024;
    var imageKeys = ["image", "image2", "image3", "image4"];
    var removedImagePaths = new Set();

    function showError(message, error) {
        loading.hidden = true;
        errorMessage.textContent = message;
        errorMessage.hidden = false;
        if (error) {
            console.error(message, error);
        }
    }

    function updateImageRows() {
        var rows = imageList.querySelectorAll(".edit-image-row");
        rows.forEach(function (row) {
            var imageKey = row.dataset.imageKey;
            var imageNumber = imageKeys.indexOf(imageKey) + 1;
            var fileInput = row.querySelector(".image-file");
            fileInput.id = "item-image-file-" + imageNumber;
            row.querySelector(".image-file-label").htmlFor = fileInput.id;
            row.querySelector(".image-file-label").textContent =
                "Choose image " + imageNumber + " from device";
            row.querySelector(".image-remove").setAttribute("aria-label", "Remove image " + imageNumber);
        });
        imageAddButton.disabled = rows.length >= maxImages;
    }

    function releaseLocalImagePreview(row) {
        var previewUrl = row.dataset.localPreviewUrl;
        if (previewUrl) {
            URL.revokeObjectURL(previewUrl);
            delete row.dataset.localPreviewUrl;
        }
    }

    function setImagePreview(row) {
        var path = row.querySelector(".image-path").value.trim();
        var preview = row.querySelector(".image-preview");
        var file = row.querySelector(".image-file").files[0];
        releaseLocalImagePreview(row);
        if (file) {
            row.dataset.localPreviewUrl = URL.createObjectURL(file);
            preview.src = row.dataset.localPreviewUrl;
            preview.hidden = false;
            return;
        }
        if (!path) {
            preview.removeAttribute("src");
            preview.hidden = true;
            return;
        }

        preview.src = new URL(path, new URL("/items.json", window.location.origin)).href;
        preview.hidden = false;
    }

    function getManagedImagePath(path) {
        var normalizedPath = String(path || "").replace(/^\/+/, "");
        var isImagePath = /^p\/[A-Za-z0-9_-]+\/\d{2,}\.(?:jpg|png|webp|gif)$/.test(normalizedPath);
        return isImagePath && normalizedPath.indexOf("p/" + itemId + "/") === 0
            ? normalizedPath
            : null;
    }

    function addImageRow(value, requestedKey) {
        if (imageList.querySelectorAll(".edit-image-row").length >= maxImages) {
            return;
        }

        var usedKeys = Array.from(imageList.querySelectorAll(".edit-image-row")).map(function (row) {
            return row.dataset.imageKey;
        });
        var imageKey = requestedKey || imageKeys.find(function (key) {
            return usedKeys.indexOf(key) === -1;
        });
        if (!imageKey) {
            return;
        }
        if (usedKeys.indexOf(imageKey) !== -1) {
            return;
        }

        var row = imageTemplate.content.firstElementChild.cloneNode(true);
        row.dataset.imageKey = imageKey;
        var input = row.querySelector(".image-path");
        input.value = value || "";
        row.querySelector(".image-file").addEventListener("change", function (event) {
            var file = event.target.files[0];
            var fileName = row.querySelector(".image-file-name");
            if (file && file.size > maxImageSize) {
                event.target.value = "";
                fileName.textContent = "No replacement selected";
                updateImageRows();
                setImagePreview(row);
                document.getElementById("edit-status").textContent =
                    "Each image must be no larger than 10 MB.";
                return;
            }
            fileName.textContent = file ? file.name : "No replacement selected";
            document.getElementById("edit-status").textContent = "";
            updateImageRows();
            setImagePreview(row);
        });
        row.querySelector(".image-remove").addEventListener("click", function () {
            var removedPath = getManagedImagePath(input.value);
            if (removedPath) {
                removedImagePaths.add(removedPath);
            }
            releaseLocalImagePreview(row);
            row.remove();
            updateImageRows();
        });
        var nextRow = Array.from(imageList.querySelectorAll(".edit-image-row")).find(function (existingRow) {
            return imageKeys.indexOf(existingRow.dataset.imageKey) > imageKeys.indexOf(imageKey);
        });
        imageList.insertBefore(row, nextRow || null);
        updateImageRows();
        setImagePreview(row);
    }

    function updateOptionRows() {
        optionList.querySelectorAll(".edit-option-row").forEach(function (row, index) {
            var rowNumber = index + 1;
            var nameInput = row.querySelector(".option-name");
            var priceInput = row.querySelector(".option-price");
            nameInput.id = "option-name-" + rowNumber;
            row.querySelector(".option-name-label").htmlFor = nameInput.id;
            priceInput.id = "option-price-" + rowNumber;
            row.querySelector(".option-price-label").htmlFor = priceInput.id;
        });
    }

    function addOptionRow(option) {
        var row = optionTemplate.content.firstElementChild.cloneNode(true);
        var optionName = row.querySelector(".option-name");
        var optionPrice = row.querySelector(".option-price");
        row.querySelector(".option-id").value =
            option && option.id !== undefined ? option.id : "";
        optionName.value = option && option.name ? option.name : "";
        optionPrice.value =
            option && option.price !== undefined && option.price !== null ? option.price : "";
        row.querySelector(".option-remove").addEventListener("click", function () {
            row.remove();
            updateOptionRows();
        });
        optionList.appendChild(row);
        updateOptionRows();
    }

    function populateItem(item) {
        var currentItem = item;
        removedImagePaths.clear();
        document.getElementById("item-id").value = item.id;
        document.getElementById("item-url").value = item.url || "item.html?item=" + item.id;
        document.getElementById("item-name").value = item.name || "";
        document.getElementById("item-price").value = item.price || "";
        document.getElementById("item-category").value = item.category || "";
        document.getElementById("item-description").value = item.description || "";

        imageKeys.forEach(function (key) {
            if (item[key]) {
                addImageRow(item[key], key);
            }
        });
        if (imageList.querySelectorAll(".edit-image-row").length === 0) {
            addImageRow("");
        }
        imageAddButton.addEventListener("click", function () {
            addImageRow("");
        });

        var select = item.select;
        var options = select && Array.isArray(select.options) ? select.options : [];
        document.getElementById("option-label").value =
            select && typeof select === "object" ? (select.label || "") : (typeof select === "string" ? select : "");
        optionsToggle.checked = options.length > 0;
        optionFields.hidden = !optionsToggle.checked;
        options.forEach(function (option) {
            addOptionRow(option);
        });
        document.getElementById("add-option").addEventListener("click", function () {
            addOptionRow(null);
        });
        optionsToggle.addEventListener("change", function () {
            optionFields.hidden = !optionsToggle.checked;
            if (optionsToggle.checked && optionList.querySelectorAll(".edit-option-row").length === 0) {
                addOptionRow(null);
            }
        });
        form.addEventListener("submit", async function (event) {
            event.preventDefault();
            var status = document.getElementById("edit-status");
            var saveButton = form.querySelector(".edit-save");
            var product = {
                name: document.getElementById("item-name").value.trim(),
                price: document.getElementById("item-price").value.trim(),
                category: document.getElementById("item-category").value.trim(),
                description: document.getElementById("item-description").value.trim(),
            };
            if (Number.isInteger(currentItem.golf)) {
                product.golf = currentItem.golf;
            }

            if (optionsToggle.checked) {
                var optionRows = Array.from(optionList.querySelectorAll(".edit-option-row"));
                var maxExistingId = optionRows.reduce(function (maximum, row) {
                    var value = Number(row.querySelector(".option-id").value);
                    return Number.isInteger(value) ? Math.max(maximum, value) : maximum;
                }, 0);
                var nextId = maxExistingId;
                var options = optionRows.map(function (row) {
                    var id = row.querySelector(".option-id").value;
                    if (!id) {
                        nextId += 1;
                        id = String(nextId);
                    }
                    return {
                        id: id,
                        name: row.querySelector(".option-name").value.trim(),
                        price: row.querySelector(".option-price").value.trim(),
                    };
                });
                if (options.length === 0 || options.some(function (option) { return !option.name; })) {
                    status.textContent = "Adiciona pelo menos uma opção e preenche o nome de cada uma.";
                    return;
                }
                product.select = {
                    label: document.getElementById("option-label").value.trim(),
                    options: options,
                };
            }

            saveButton.disabled = true;
            try {
                if (!window.VazerkProductsApi
                    || typeof window.VazerkProductsApi.saveProduct !== "function"
                    || typeof window.VazerkProductsApi.uploadProductImage !== "function") {
                    throw new Error("O serviço de produtos não está disponível.");
                }
                var imageRows = Array.from(imageList.querySelectorAll(".edit-image-row"));
                var cleanupImagePaths = new Set(removedImagePaths);
                var imageNumber = 0;
                for (var index = 0; index < imageRows.length; index += 1) {
                    var row = imageRows[index];
                    var pathInput = row.querySelector(".image-path");
                    var fileInput = row.querySelector(".image-file");
                    var file = fileInput.files[0];
                    var path = pathInput.value.trim();
                    if (file) {
                        status.textContent = "A enviar a imagem " + (index + 1) + " para o GitHub...";
                        var uploadResult = await window.VazerkProductsApi.uploadProductImage(
                            file,
                            itemId,
                            path ? index + 1 : null,
                            path
                        );
                        path = uploadResult.path;
                        uploadResult.cleanupPaths.forEach(function (cleanupPath) {
                            cleanupImagePaths.add(cleanupPath);
                        });
                        pathInput.value = path;
                        fileInput.value = "";
                        row.querySelector(".image-file-name").textContent = "Image uploaded";
                        updateImageRows();
                        setImagePreview(row);
                    }
                    if (!path) {
                        continue;
                    }
                    imageNumber += 1;
                    product[imageNumber === 1 ? "image" : "image" + imageNumber] = path;
                }

                if (imageNumber === 0) {
                    status.textContent = "Keep or choose at least one product image.";
                    return;
                }
                if (cleanupImagePaths.size > 0) {
                    product.cleanupImagePaths = Array.from(cleanupImagePaths);
                }
                status.textContent = "A guardar as alterações...";
                var result = await window.VazerkProductsApi.saveProduct(itemId, product);
                document.getElementById("item-url").value = result.product.url;
                status.textContent = "Alterações guardadas.";
            } catch (error) {
                status.textContent = error.message || "Não foi possível guardar as alterações.";
            } finally {
                saveButton.disabled = false;
            }
        });
        var deleteButton = document.getElementById("delete-item");
        var deleteConfirmation = document.getElementById("delete-confirmation");
        var deleteConfirmationDialog = deleteConfirmation.querySelector(".delete-confirmation-dialog");
        var deleteConfirmationDescription = document.getElementById("delete-confirm-description");
        var deleteConfirmationCancel = document.getElementById("delete-confirm-cancel");
        var deleteConfirmationSubmit = document.getElementById("delete-confirm-submit");
        var previousBodyOverflow = "";

        function closeDeleteConfirmation(restoreFocus) {
            deleteConfirmation.hidden = true;
            document.body.style.overflow = previousBodyOverflow;
            if (restoreFocus) {
                deleteButton.focus();
            }
        }

        deleteButton.addEventListener("click", function () {
            deleteConfirmationDescription.textContent =
                "Delete " + (currentItem.name || "item") + " (ID " + itemId + ")? "
                + "This also permanently deletes its GitHub image folder p/" + itemId + "/. "
                + "The ID will not be reused.";
            previousBodyOverflow = document.body.style.overflow;
            document.body.style.overflow = "hidden";
            deleteConfirmation.hidden = false;
            deleteConfirmationCancel.focus();
        });
        deleteConfirmationCancel.addEventListener("click", function () {
            closeDeleteConfirmation(true);
        });
        deleteConfirmation.addEventListener("click", function (event) {
            if (event.target === deleteConfirmation) {
                closeDeleteConfirmation(true);
            }
        });
        deleteConfirmationDialog.addEventListener("keydown", function (event) {
            if (event.key === "Escape") {
                event.preventDefault();
                closeDeleteConfirmation(true);
                return;
            }
            if (event.key === "Tab" && event.shiftKey
                && document.activeElement === deleteConfirmationCancel) {
                event.preventDefault();
                deleteConfirmationSubmit.focus();
            } else if (event.key === "Tab" && !event.shiftKey
                && document.activeElement === deleteConfirmationSubmit) {
                event.preventDefault();
                deleteConfirmationCancel.focus();
            }
        });
        deleteConfirmationSubmit.addEventListener("click", async function () {
            closeDeleteConfirmation(false);
            var status = document.getElementById("edit-status");
            var saveButton = form.querySelector(".edit-save");
            deleteButton.disabled = true;
            saveButton.disabled = true;
            status.textContent = "A apagar o item e as suas imagens...";
            status.focus();
            try {
                if (!window.VazerkProductsApi
                    || typeof window.VazerkProductsApi.deleteProduct !== "function") {
                    throw new Error("O serviço de produtos não está disponível.");
                }
                await window.VazerkProductsApi.deleteProduct(itemId);
                window.location.href = "/admin/items/";
            } catch (error) {
                status.textContent = error.message || "Não foi possível apagar o item.";
                deleteButton.disabled = false;
                saveButton.disabled = false;
                deleteButton.focus();
            }
        });

        loading.hidden = true;
        form.hidden = false;
        window.addEventListener("beforeunload", function () {
            imageList.querySelectorAll(".edit-image-row").forEach(releaseLocalImagePreview);
        });
    }

    if (!itemId) {
        showError("No item ID was provided in the page URL.");
        return;
    }

    if (!window.VazerkProductsApi) {
        showError("The product service is unavailable.");
        return;
    }

    window.VazerkProductsApi.getProducts()
        .then(function (items) {
            var item = items.find(function (product) {
                return product && String(product.id) === itemId;
            });
            if (!item) {
                showError("No product was found with ID " + itemId + ".");
                return;
            }
            populateItem(item);
        })
        .catch(function (error) {
            showError("Could not load this product. Please try again later.", error);
        });
})();
