(function () {
  if (window.__vazerkItemPageLoaded) {
    return;
  }
  window.__vazerkItemPageLoaded = true;

  var currentDetailItem = null;

  function formatDayMonth(date) {
    var monthAbbreviations = [
      "jan", "feb", "mar", "apr", "may", "jun",
      "jul", "aug", "sep", "oct", "nov", "dec"
    ];
    var day = String(date.getDate());
    var month = monthAbbreviations[date.getMonth()];

    return month + " " + day;
  }

  function setEstimatedDeliveryRange() {
    var pt2Delivery = document.querySelector(".pt2 a");
    if (!pt2Delivery) {
      return;
    }

    var now = new Date();
    var inFiveDays = new Date(now);
    inFiveDays.setDate(now.getDate() + 5);

    var inFourteenDays = new Date(now);
    inFourteenDays.setDate(now.getDate() + 14);

    pt2Delivery.textContent = formatDayMonth(inFiveDays) + " - " + formatDayMonth(inFourteenDays);
  }

  function bindGalleryClick() {
    document.querySelectorAll(".p-container .gallery ul").forEach(function (gallery) {
      if (gallery.dataset.galleryClickBound === "true") {
        return;
      }

      gallery.dataset.galleryClickBound = "true";
      gallery.addEventListener("click", function (event) {
        var item = event.target.closest(".gallery-item");
        var mainPhoto = document.getElementById("main_photo");
        if (!item || !gallery.contains(item) || !mainPhoto) {
          return;
        }

        var newImage = item.getAttribute("photo");

        if (currentDetailItem) {
          if (item.id === "photo1" && currentDetailItem.image) {
            newImage = currentDetailItem.image;
          } else if (item.id === "photo2" && currentDetailItem.image2) {
            newImage = currentDetailItem.image2;
          } else if (item.id === "photo3" && currentDetailItem.image3) {
            newImage = currentDetailItem.image3;
          } else if (item.id === "photo4" && currentDetailItem.image4) {
            newImage = currentDetailItem.image4;
          } else if (item.id === "photo5" && currentDetailItem.image5) {
            newImage = currentDetailItem.image5;
          } else if (item.id === "photo6" && currentDetailItem.image6) {
            newImage = currentDetailItem.image6;
          }
        }

        if (newImage) {
          var normalizedImage = new URL(newImage, getItemsJsonUrl()).href;
          mainPhoto.style.backgroundImage = "url('" + normalizedImage + "')";
        }
      });
    });
  }

  function removeGalleryItemsWithoutBackground() {
    document.querySelectorAll(".p-container .gallery li").forEach(function (item) {
      var backgroundImage = window.getComputedStyle(item).backgroundImage;
      if (!backgroundImage || backgroundImage === "none") {
        item.remove();
      }
    });
  }

  function bindGalleryDrag() {
    document.querySelectorAll(".p-container .gallery ul").forEach(function (gallery) {
      var startX = 0;
      var startScrollLeft = 0;
      var dragged = false;
      var pointerDown = false;
      var activePointerId = null;

      gallery.addEventListener("pointerdown", function (event) {
        if (event.pointerType === "mouse" && event.button !== 0) {
          return;
        }

        pointerDown = true;
        activePointerId = event.pointerId;
        startX = event.clientX;
        startScrollLeft = gallery.scrollLeft;
        dragged = false;
        gallery.style.cursor = "grabbing";
      });

      gallery.addEventListener("pointermove", function (event) {
        if (!pointerDown || event.pointerId !== activePointerId) {
          return;
        }

        var distance = event.clientX - startX;
        if (Math.abs(distance) > 4) {
          if (!gallery.hasPointerCapture(event.pointerId)) {
            gallery.setPointerCapture(event.pointerId);
          }
          dragged = true;
        }

        gallery.scrollLeft = startScrollLeft - distance;
      });

      function endDrag(event) {
        if (event.pointerId === activePointerId && gallery.hasPointerCapture(event.pointerId)) {
          gallery.releasePointerCapture(event.pointerId);
        }
        if (event.pointerId === activePointerId) {
          pointerDown = false;
          activePointerId = null;
        }
        gallery.style.cursor = "grab";
      }

      gallery.addEventListener("pointerup", endDrag);
      gallery.addEventListener("pointercancel", endDrag);

      gallery.addEventListener("click", function (event) {
        if (dragged) {
          event.stopPropagation();
          event.preventDefault();
          dragged = false;
        }
      }, true);
    });
  }

  function getItemsJsonUrl() {
    var documentScript = document.currentScript || document.querySelector('script[src*="item-page.js"]');
    if (documentScript && documentScript.src) {
      return new URL("items.json", documentScript.src).href;
    }

    return "items.json";
  }

  function loadProductItemsFromJson() {
    var itemsUrl = getItemsJsonUrl();
    var usesProductApi = window.location.origin === "https://vazerk.com"
      || (window.location.hostname === "localhost" && window.location.port === "5501");
    var pathName = window.location.pathname.toLowerCase();
    var isIndexPage = pathName === "/" || pathName.endsWith("/index.html") || pathName.endsWith("index.html");

    fetch(usesProductApi ? "https://x2scale.tiagorgc2002.workers.dev/products" : itemsUrl)
      .then(function (response) {
        if (!response.ok) {
          throw new Error("Nao foi possivel carregar o catalogo: " + response.status);
        }

        return response.json();
      })
      .then(function (result) {
        var items = usesProductApi ? result.products : result;
        if (!Array.isArray(items)) {
          throw new Error("O catalogo de produtos tem um formato invalido.");
        }
        var itemsById = new Map();
        var itemsByUrl = new Map();
        var currentGolf = window.location.pathname.includes("golf3") ? 3
          : window.location.pathname.includes("golf4") ? 4
          : window.location.pathname.includes("golf5") ? 5
          : window.location.pathname.includes("golf6") ? 6
          : null;

        var filteredItems = currentGolf === null
          ? items
          : items.filter(function (item) {
            return item.golf === currentGolf;
          });

        filteredItems.forEach(function (item) {
          if (item.id !== undefined) {
            itemsById.set(String(item.id), item);
          }

          if (item.url) {
            itemsByUrl.set(item.url, item);
          }
        });

        var productsContainer = document.querySelector(".products");
        var productsList = productsContainer ? productsContainer.querySelector("ul") : null;

        function compareByNameThenId(a, b) {
          var nameA = (a && a.name ? a.name : "").trim();
          var nameB = (b && b.name ? b.name : "").trim();
          var byName = nameA.localeCompare(nameB, "pt", { sensitivity: "base" });

          if (byName !== 0) {
            return byName;
          }

          return Number(a.id || 0) - Number(b.id || 0);
        }

        function compareById(a, b) {
          var idA = Number(a && a.id);
          var idB = Number(b && b.id);
          if (Number.isFinite(idA) && Number.isFinite(idB)) {
            return idA - idB;
          }
          if (Number.isFinite(idA) !== Number.isFinite(idB)) {
            return Number.isFinite(idA) ? -1 : 1;
          }
          return String(a && a.id || "").localeCompare(String(b && b.id || ""));
        }

        function fillProductLi(li, item) {
          var productLink = li.querySelector(".product-link");
          var nameLink = li.querySelector(".name-link");
          var priceText = li.querySelector(".price-text");
          var imageDiv = li.querySelector(".image");

          if (productLink) {
            productLink.href = item.url || "#";
          }

          if (nameLink) {
            nameLink.href = item.url || "#";
            nameLink.textContent = item.name || "";
          }

          if (priceText) {
            priceText.textContent = item.price || "";
          }

          if (imageDiv) {
            imageDiv.style.backgroundImage = item.image ? "url('" + item.image + "')" : "none";
          }
        }

        function createProductLi(item) {
          var li = document.createElement("li");
          li.innerHTML =
            '<div class="area">'
            + '<a class="product-link" href="#">'
            + '<div class="image"></div>'
            + "</a>"
            + '<div class="info">'
            + '<div class="name"><a class="name-link" href="#"></a></div>'
            + '<div class="price"><a class="price-text"></a></div>'
            + "</div>"
            + "</div>";

          fillProductLi(li, item);
          return li;
        }

        if (isIndexPage && productsContainer) {
          var orderedItems = filteredItems
            .slice()
            .sort(compareById);

          productsContainer.innerHTML = "";

          var flatList = document.createElement("ul");
          orderedItems.forEach(function (item) {
            flatList.appendChild(createProductLi(item));
          });

          productsContainer.appendChild(flatList);
        } else {
          if (productsContainer && !productsList) {
            productsList = document.createElement("ul");
            productsContainer.appendChild(productsList);
          }

          if (productsList) {
            while (productsList.children.length < filteredItems.length) {
              productsList.appendChild(createProductLi({}));
            }

            while (productsList.children.length > filteredItems.length) {
              productsList.removeChild(productsList.lastElementChild);
            }

            Array.from(productsList.children).forEach(function (li, index) {
              var item = filteredItems[index] || null;

              if (!item) {
                li.style.display = "none";
                return;
              }

              li.style.display = "";
              fillProductLi(li, item);
            });
          }
        }

        function normalizeItemReference(reference) {
          if (reference === undefined || reference === null) {
            return "";
          }

          return String(reference)
            .trim()
            .split("#")[0]
            .replace(/\\/g, "/")
            .replace(/^\/+/, "");
        }

        function getItemByReference(reference) {
          if (reference === undefined || reference === null) {
            return null;
          }

          var normalizedReference = normalizeItemReference(reference);
          if (!normalizedReference) {
            return null;
          }

          if (itemsById.has(String(normalizedReference))) {
            return itemsById.get(String(normalizedReference));
          }

          if (itemsByUrl.has(normalizedReference)) {
            return itemsByUrl.get(normalizedReference);
          }

          for (var _i = 0, _arr = Array.from(itemsByUrl.entries()); _i < _arr.length; _i++) {
            var _entry = _arr[_i];
            var itemUrl = _entry[0];
            var item = _entry[1];
            var normalizedItemUrl = normalizeItemReference(itemUrl);

            if (normalizedItemUrl === normalizedReference) {
              return item;
            }

            var queryMatch = normalizedItemUrl.match(/(?:^|[?&])item=([^&]+)/);
            if (queryMatch && queryMatch[1] === normalizedReference) {
              return item;
            }
          }

          return null;
        }

        function getDetailItemFromPageUrl() {
          var bodyUrl = document.body.dataset.itemUrl;
          var bodyItem = getItemByReference(bodyUrl);
          if (bodyItem) {
            return bodyItem;
          }

          var params = new URLSearchParams(window.location.search);
          ["item", "url", "product", "id"].forEach(function (key) {
            if (currentDetailItem) {
              return;
            }

            var value = params.get(key);
            var matchedItem = getItemByReference(value);
            if (matchedItem) {
              currentDetailItem = matchedItem;
            }
          });

          if (currentDetailItem) {
            return currentDetailItem;
          }

          var path = window.location.pathname.replace(/\\/g, "/").replace(/^\/+/, "");
          return getItemByReference(path);
        }

        var detailItem = getDetailItemFromPageUrl();
        currentDetailItem = detailItem;

        if (!detailItem) {
          var productNameFallback = document.querySelector(".product_name a");
          var productPriceFallback = document.querySelector(".product_price a");
          var optionsTitleFallback = document.querySelector(".options_title a");

          if (productNameFallback) {
            productNameFallback.textContent = "Product not available";
          }

          if (productPriceFallback) {
            productPriceFallback.textContent = "-";
          }

          if (optionsTitleFallback) {
            optionsTitleFallback.textContent = "Unavailable";
          }

          var mainPhotoFallback = document.getElementById("main_photo");
          if (mainPhotoFallback) {
            mainPhotoFallback.style.backgroundImage = "none";
          }

          removeGalleryItemsWithoutBackground();
          return;
        }

        var productName = document.querySelector(".product_name a");
        var productPrice = document.querySelector(".product_price a");
        var productDescription = document.querySelector(".product_description a");
        var optionsTitle = document.querySelector(".options_title a");
        var optionsTitleContainer = document.querySelector(".options_title");
        var cartLink = document.getElementById("cartLink");
        var buyLink = document.getElementById("buyLink");
        var optionsList = document.querySelector(".options_list ul");
        var hasOptions = detailItem.select && Array.isArray(detailItem.select.options) && detailItem.select.options.length > 0;
        var selectedOption = null;

        if (optionsTitleContainer) {
          optionsTitleContainer.style.display = hasOptions ? "" : "none";
        }

        if (productName) {
          productName.textContent = detailItem.name || productName.textContent;
        }

        if (productPrice) {
          productPrice.textContent = detailItem.price || productPrice.textContent;
        }

        if (productDescription) {
          productDescription.textContent = detailItem.description || "";
        }

        if (optionsTitle) {
          if (typeof detailItem.select === "string") {
            optionsTitle.textContent = detailItem.select;
          } else {
            optionsTitle.textContent = (detailItem.select && detailItem.select.label) || optionsTitle.textContent;
          }
        }

        if (cartLink) {
          cartLink.href = "cart.html";
          cartLink.setAttribute("aria-disabled", "false");
          cartLink.addEventListener("click", function (event) {
            event.preventDefault();

            if (cartLink.dataset.pending === "true") {
              return;
            }

            if (!window.VazerkCart || typeof window.VazerkCart.add !== "function") {
              alert("O carrinho nao esta disponivel.");
              return;
            }

            cartLink.dataset.pending = "true";
            cartLink.setAttribute("aria-busy", "true");

            window.VazerkCart.add(detailItem, selectedOption)
              .then(function () {
                window.location.href = "cart.html";
              })
              .catch(function (error) {
                cartLink.dataset.pending = "false";
                cartLink.removeAttribute("aria-busy");

                if (error.code === "auth-required" && typeof window.VazerkOpenAuthModal === "function") {
                  window.VazerkOpenAuthModal();
                  return;
                }

                console.error("Nao foi possivel adicionar o produto ao carrinho.", error);
                alert(error.message || "Erro ao adicionar o produto ao carrinho.");
              });
          });
        }

        if (buyLink) {
          buyLink.href = "#";
          buyLink.setAttribute("aria-disabled", "false");
          buyLink.addEventListener("click", function (event) {
            event.preventDefault();

            if (buyLink.dataset.pending === "true") {
              return;
            }

            if (typeof comprar !== "function") {
              alert("O servico de pagamento nao esta disponivel.");
              return;
            }

            if (!window.VazerkCart || typeof window.VazerkCart.requireAuthenticatedUser !== "function") {
              alert("A autenticacao nao esta disponivel.");
              return;
            }

            buyLink.dataset.pending = "true";
            buyLink.setAttribute("aria-busy", "true");

            window.VazerkCart.requireAuthenticatedUser()
              .then(function () {
                return comprar(detailItem.id, selectedOption && selectedOption.id);
              })
              .catch(function (error) {
                buyLink.dataset.pending = "false";
                buyLink.removeAttribute("aria-busy");

                if (error.code === "auth-required" && typeof window.VazerkOpenAuthModal === "function") {
                  window.VazerkOpenAuthModal();
                  return;
                }

                console.error("Nao foi possivel iniciar o pagamento.", error);
                alert(error.message || "Erro ao criar pagamento.");
              });
          });
        }

        if (optionsList && hasOptions) {
          optionsList.innerHTML = "";
          detailItem.select.options.forEach(function (option, index) {
            var li = document.createElement("li");
            li.id = String(option.id);

            var anchor = document.createElement("a");
            anchor.href = "#";
            anchor.textContent = option.name || ("Option " + option.id);

            li.appendChild(anchor);
            optionsList.appendChild(li);

            li.addEventListener("click", function (event) {
              event.preventDefault();
              optionsList.querySelectorAll("li").forEach(function (el) {
                el.classList.remove("selected");
              });
              li.classList.add("selected");
              selectedOption = option;
            });

            if (index === 0) {
              li.classList.add("selected");
              selectedOption = option;
            }
          });
        }

        var mainPhotoElement = document.getElementById("main_photo");
        if (mainPhotoElement && detailItem.image) {
          var photoUrl = new URL(detailItem.image, itemsUrl).href;
          mainPhotoElement.style.backgroundImage = "url('" + photoUrl + "')";
        }

        ["image", "image2", "image3", "image4", "image5", "image6"].forEach(function (key, index) {
          var imageValue = detailItem[key];
          if (!imageValue) {
            return;
          }

          var photo = document.getElementById("photo" + (index + 1));
          if (!photo) {
            return;
          }

          var imageUrl = new URL(imageValue, itemsUrl).href;
          photo.style.backgroundImage = "url('" + imageUrl + "')";
          photo.setAttribute("photo", imageValue);
        });
        removeGalleryItemsWithoutBackground();
      })
      .catch(function (error) {
        removeGalleryItemsWithoutBackground();
        console.error("Erro ao carregar o catálogo:", error);
      });
  }

  function initializeItemPage() {
    setEstimatedDeliveryRange();
    bindGalleryClick();
    bindGalleryDrag();
    loadProductItemsFromJson();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initializeItemPage);
  } else {
    initializeItemPage();
  }
})();
