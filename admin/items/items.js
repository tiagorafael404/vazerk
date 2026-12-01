(function () {
    var productsList = document.getElementById("products-list");
    var loadError = document.getElementById("items-load-error");

    function openEditPage(itemId) {
        window.location.href = "/admin/items/edit.html?item=" + encodeURIComponent(itemId);
    }

    function createProductItem(item) {
        var listItem = document.createElement("li");
        var area = document.createElement("div");
        var image = document.createElement("div");
        var info = document.createElement("div");
        var name = document.createElement("div");
        var price = document.createElement("div");

        listItem.className = "admin-item";
        listItem.tabIndex = 0;
        listItem.setAttribute("role", "link");
        listItem.setAttribute("aria-label", "Edit " + (item.name || "item " + item.id));
        listItem.addEventListener("click", function () {
            openEditPage(item.id);
        });
        listItem.addEventListener("keydown", function (event) {
            if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                openEditPage(item.id);
            }
        });

        area.className = "area";
        image.className = "image";
        if (item.image) {
            var imageUrl = new URL(item.image, new URL("/items.json", window.location.origin));
            image.style.backgroundImage = "url(" + JSON.stringify(imageUrl.href) + ")";
        }

        info.className = "info";
        name.className = "name";
        name.textContent = item.name || "";
        price.className = "price";
        price.textContent = item.price || "";

        info.appendChild(name);
        info.appendChild(price);
        area.appendChild(image);
        area.appendChild(info);
        listItem.appendChild(area);
        return listItem;
    }

    if (!productsList || !loadError) {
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

            productsList.replaceChildren();
            items.forEach(function (item) {
                if (!item || item.id === undefined || item.id === null) {
                    throw new Error("A product is missing its item ID.");
                }
                productsList.appendChild(createProductItem(item));
            });
        })
        .catch(function (error) {
            loadError.hidden = false;
            loadError.textContent = "Could not load products. Please try again later.";
            console.error("Could not load admin products:", error);
        });
})();
