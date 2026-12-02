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
        rows.forEach(function (row, index) {
            var imageNumber = index + 1;
            var pathInput = row.querySelector(".image-path");
            pathInput.id = "item-image-" + imageNumber;
            pathInput.name = imageNumber === 1 ? "image" : "image" + imageNumber;
            row.querySelector(".image-label").htmlFor = pathInput.id;
            row.querySelector(".image-label").textContent = "Image " + imageNumber + " path";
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

    function addImageRow(value) {
        if (imageList.querySelectorAll(".edit-image-row").length >= maxImages) {
            return;
        }

        var row = imageTemplate.content.firstElementChild.cloneNode(true);
        var input = row.querySelector(".image-path");
        input.value = value || "";
        input.addEventListener("input", function () {
            setImagePreview(row);
        });
        row.querySelector(".image-remove").addEventListener("click", function () {
            row.remove();
            updateImageRows();
        });
        imageList.appendChild(row);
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
        document.getElementById("item-id").value = item.id;
        document.getElementById("item-url").value = item.url || "item.html?item=" + item.id;
        document.getElementById("item-name").value = item.name || "";
        document.getElementById("item-price").value = item.price || "";
        document.getElementById("item-category").value = item.category || "";
        document.getElementById("item-description").value = item.description || "";

        ["image", "image2", "image3", "image4"].forEach(function (key) {
            if (item[key]) {
                addImageRow(item[key]);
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
        form.addEventListener("submit", function (event) {
            event.preventDefault();
        });

        loading.hidden = true;
        form.hidden = false;
    }

    if (!itemId) {
        showError("No item ID was provided in the page URL.");
        return;
    }

    fetch("/items.json")
        .then(function (response) {
            if (!response.ok) {
                throw new Error("Could not load items.json: " + response.status);
            }
            return response.json();
        })
        .then(function (items) {
            if (!Array.isArray(items)) {
                throw new Error("items.json must contain a list of products.");
            }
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
