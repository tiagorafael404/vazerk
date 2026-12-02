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
    var imageKeys = ["image", "image2", "image3", "image4"];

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
            var pathInput = row.querySelector(".image-path");
            pathInput.id = "item-image-" + imageNumber;
            pathInput.name = imageKey;
            row.querySelector(".image-label").htmlFor = pathInput.id;
            row.querySelector(".image-label").textContent = "Image " + imageNumber + " path";
            var fileInput = row.querySelector(".image-file");
            fileInput.id = "item-image-file-" + imageNumber;
            row.querySelector(".image-file-label").htmlFor = fileInput.id;
            row.querySelector(".image-remove").setAttribute("aria-label", "Remove image " + imageNumber);
        });
        imageAddButton.disabled = rows.length >= maxImages;
    }

    function setImagePreview(row) {
        var path = row.querySelector(".image-path").value.trim();
        var preview = row.querySelector(".image-preview");
        if (!path) {
            preview.removeAttribute("src");
            preview.hidden = true;
            return;
        }

        preview.src = new URL(path, new URL("/items.json", window.location.origin)).href;
        preview.hidden = false;
    }

    function clearFilePreview(row) {
        var fileInput = row.querySelector(".image-file");
        if (fileInput.dataset.previewUrl) {
            URL.revokeObjectURL(fileInput.dataset.previewUrl);
            delete fileInput.dataset.previewUrl;
        }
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
        input.addEventListener("input", function () {
            var fileInput = row.querySelector(".image-file");
            clearFilePreview(row);
            fileInput.value = "";
            setImagePreview(row);
        });
        row.querySelector(".image-file").addEventListener("change", function (event) {
            clearFilePreview(row);
            var file = event.target.files[0];
            if (!file) {
                setImagePreview(row);
                return;
            }
            var preview = row.querySelector(".image-preview");
            var previewUrl = URL.createObjectURL(file);
            event.target.dataset.previewUrl = previewUrl;
            preview.src = previewUrl;
            preview.hidden = false;
        });
        row.querySelector(".image-remove").addEventListener("click", function () {
            clearFilePreview(row);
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
            var files = {};
            var imageNumber = 0;
            imageList.querySelectorAll(".edit-image-row").forEach(function (row) {
                var key;
                var path = row.querySelector(".image-path").value.trim();
                var fileInput = row.querySelector(".image-file");
                if (!path && fileInput.files.length === 0) {
                    return;
                }
                imageNumber += 1;
                key = imageNumber === 1 ? "image" : "image" + imageNumber;
                if (fileInput.files.length > 0) {
                    files[key] = fileInput.files[0];
                }
                if (path) {
                    product[key] = path;
                }
            });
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

            status.textContent = "A guardar as alterações...";
            saveButton.disabled = true;
            try {
                if (!window.VazerkProductsApi) {
                    throw new Error("O serviço de produtos não está disponível.");
                }
                var result = await window.VazerkProductsApi.saveProduct(itemId, product, files);
                document.getElementById("item-url").value = result.product.url;
                status.textContent = "Alterações guardadas.";
            } catch (error) {
                status.textContent = error.message || "Não foi possível guardar as alterações.";
            } finally {
                saveButton.disabled = false;
            }
        });

        loading.hidden = true;
        form.hidden = false;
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
