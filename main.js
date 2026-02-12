const grid = document.getElementById("grid");
const modal = document.getElementById("modal");
const overlay = document.getElementById("overlay");
let editIndex = null;

function resolveUrl(base, relative) {
  try {
    return new URL(relative, base).href;
  } catch (e) {
    return null;
  }
}

async function getBestIcon(url) {
  try {
    const controller = new AbortController();
    const id = setTimeout(() => controller.abort(), 2000);

    const response = await fetch(url, { signal: controller.signal });
    const text = await response.text();
    clearTimeout(id);

    const parser = new DOMParser();
    const doc = parser.parseFromString(text, "text/html");

    const iconSelectors = [
      'link[rel="apple-touch-icon"]',
      'link[rel="icon"][sizes="192x192"]',
      'link[rel="icon"][sizes="512x512"]',
      'link[rel="icon"][sizes="180x180"]',
      'link[rel*="icon"]'
    ];

    let bestHref = null;

    for (const selector of iconSelectors) {
      const el = doc.querySelector(selector);
      if (el && el.getAttribute('href')) {
        bestHref = el.getAttribute('href');
        break;
      }
    }

    if (bestHref) return resolveUrl(url, bestHref);
  } catch (e) {
    console.log("HTML parse failed, falling back to guessing:", e);
  }

  const origin = new URL(url).origin;
  const commonPaths = [
    `${origin}/apple-touch-icon.png`,
    `${origin}/favicon.ico`,
    `${origin}/logo.png`
  ];

  for (const path of commonPaths) {
    if (await checkImage(path)) return path;
  }

  return null;
}

function checkImage(url) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(true);
    img.onerror = () => resolve(false);
    img.src = url;
  });
}

function isTransparentIcon(img) {
  try {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    canvas.width = img.width;
    canvas.height = img.height;
    ctx.drawImage(img, 0, 0);

    const corners = [
      ctx.getImageData(0, 0, 1, 1).data,
      ctx.getImageData(img.width - 1, 0, 1, 1).data,
      ctx.getImageData(0, img.height - 1, 1, 1).data,
      ctx.getImageData(img.width - 1, img.height - 1, 1, 1).data
    ];

    return corners.some(pixel => pixel[3] < 255);
  } catch (e) {
    return false;
  }
}

function hideModal() {
  modal.style.display = "none";
  overlay.style.display = "none";
  document.getElementById("newName").value = "";
  document.getElementById("newUrl").value = "";
  document.getElementById("customIcon").value = "";
}

function showModal() {
  modal.style.display = "block";
  overlay.style.display = "block";
}

function render() {
  chrome.storage.sync.get({ shortcuts: [] }, (data) => {
    grid.innerHTML = "";
    const shortcuts = data.shortcuts;

    shortcuts.forEach((s, index) => {
      const container = document.createElement("div");
      container.className = "tile";
      container.draggable = true;
      container.dataset.index = index;

      let host = "";
      try { host = new URL(s.url).hostname; } catch (e) { host = s.url; }
      const googleFallback = `https://www.google.com/s2/favicons?sz=128&domain=${host}`;
      const iconSrc = s.icon || googleFallback;

      container.innerHTML = `
        <div class="menu-btn">&#8942;</div>
        <div class="dropdown">
          <button class="edit-opt">Edit shortcut</button>
          <button class="remove-opt">Remove</button>
        </div>
        <div class="link-target" style="display:flex; flex-direction:column; align-items:center; width:100%; height:100%;">
          <div class="icon-wrapper">
            <img class="shortcut-icon">
          </div>
          <div class="title">${s.name}</div>
        </div>
      `;

      const img = container.querySelector(".shortcut-icon");

      img.crossOrigin = "anonymous";
      img.src = iconSrc;

      img.onload = () => {
        if (isTransparentIcon(img)) {
          img.classList.add('shaped-icon');
        } else {
          img.classList.add('tile-icon');
        }
      };

      img.onerror = () => {
        if (img.src !== googleFallback) {
          img.src = googleFallback;
        } else {
          const wrapper = container.querySelector(".icon-wrapper");
          wrapper.innerHTML = `<div class="letter-fallback">${s.name ? s.name[0].toUpperCase() : '?'}</div>`;
        }
      };

      container.addEventListener("dragstart", (e) => {
        e.dataTransfer.setData("text/plain", index);
        container.style.opacity = "0.4";
      });

      container.addEventListener("dragend", () => {
        container.style.opacity = "1";
        render();
      });

      container.addEventListener("dragover", (e) => {
        e.preventDefault();
        container.classList.add("drag-over");
      });

      container.addEventListener("dragleave", () => {
        container.classList.remove("drag-over");
      });

      container.addEventListener("drop", (e) => {
        e.preventDefault();
        const fromIndex = parseInt(e.dataTransfer.getData("text/plain"));
        const toIndex = index;

        if (fromIndex !== toIndex) {
          const updatedShortcuts = [...shortcuts];
          const [movedItem] = updatedShortcuts.splice(fromIndex, 1);
          updatedShortcuts.splice(toIndex, 0, movedItem);

          chrome.storage.sync.set({ shortcuts: updatedShortcuts }, render);
        }
      });

      container.addEventListener("click", (e) => {
        if (!e.target.classList.contains("menu-btn") && !e.target.closest(".dropdown")) {
          window.location.href = s.url;
        }
      });

      const menuBtn = container.querySelector(".menu-btn");
      const dropdown = container.querySelector(".dropdown");
      menuBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        const isVisible = dropdown.style.display === "flex";
        document.querySelectorAll(".dropdown").forEach(d => d.style.display = "none");
        dropdown.style.display = isVisible ? "none" : "flex";
      });
      container.querySelector(".edit-opt").addEventListener("click", (e) => {
        e.stopPropagation();
        editIndex = index;
        document.getElementById("newName").value = s.name;
        document.getElementById("newUrl").value = s.url;
        document.getElementById("customIcon").value = s.icon || "";
        showModal();
        dropdown.style.display = "none";
      });
      container.querySelector(".remove-opt").addEventListener("click", (e) => {
        e.stopPropagation();
        const updated = data.shortcuts.filter((_, i) => i !== index);
        chrome.storage.sync.set({ shortcuts: updated }, render);
      });

      grid.appendChild(container);
    });

    const addBtn = document.createElement("div");
    addBtn.className = "tile";
    addBtn.innerHTML = `
      <div class="add-wrapper">
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M7 0V14M0 7H14" stroke="#e8eaed" stroke-width="1.5" stroke-linecap="round"/>
        </svg>
      </div>
      <div class="title">Add shortcut</div>
    `;
    addBtn.addEventListener("click", () => {
      editIndex = null;
      showModal();
    });
    grid.appendChild(addBtn);
  });
}

document.getElementById("saveBtn").addEventListener("click", async () => {
  const name = document.getElementById("newName").value;
  let url = document.getElementById("newUrl").value;
  const customIcon = document.getElementById("customIcon").value;

  if (name && url) {
    if (!url.startsWith("http")) url = "https://" + url;

    let finalIcon = customIcon;

    if (!finalIcon) {
      finalIcon = await getBestIcon(url);
    }

    chrome.storage.sync.get({ shortcuts: [] }, (data) => {
      let shortcuts = [...data.shortcuts];
      const newObj = { name, url, icon: finalIcon };

      if (editIndex !== null) shortcuts[editIndex] = newObj;
      else shortcuts.push(newObj);

      chrome.storage.sync.set({ shortcuts }, () => {
        hideModal();
        render();
      });
    });
  }
});

document.getElementById("cancelBtn").addEventListener("click", hideModal);

document.addEventListener("click", (e) => {
  if (!e.target.classList.contains("menu-btn")) {
    document.querySelectorAll(".dropdown").forEach(d => d.style.display = "none");
  }
});

render();