'use strict';

(function () {
  // --- State -----------------------------------------------------------------
  let currentPrefix = ''; // e.g. "photos/2024/"

  const IMAGE_RE = /\.(jpe?g|png|gif|webp|bmp|svg|avif)$/i;

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  // --- DOM -------------------------------------------------------------------
  const breadcrumb = document.getElementById('breadcrumb');
  const listingBody = document.getElementById('listingBody');
  const emptyState = document.getElementById('emptyState');
  const loadingState = document.getElementById('loadingState');
  const fileInput = document.getElementById('fileInput');
  const uploadBtn = document.getElementById('uploadBtn');
  const newFolderBtn = document.getElementById('newFolderBtn');
  const dropZone = document.getElementById('dropZone');
  const dropHint = document.getElementById('dropHint');
  const uploadsPanel = document.getElementById('uploads');
  const uploadList = document.getElementById('uploadList');
  const toast = document.getElementById('toast');
  const lightbox = document.getElementById('lightbox');
  const lightboxImg = document.getElementById('lightboxImg');
  const lightboxTitle = document.getElementById('lightboxTitle');
  const lightboxDownload = document.getElementById('lightboxDownload');
  const lightboxLoading = document.getElementById('lightboxLoading');
  const moveModal = document.getElementById('moveModal');
  const moveTitle = document.getElementById('moveTitle');
  const moveFolderSelect = document.getElementById('moveFolderSelect');
  const rowMenu = document.getElementById('rowMenu');
  const selectAllEl = document.getElementById('selectAll');
  const selectionBar = document.getElementById('selectionBar');
  const selectionCount = document.getElementById('selectionCount');

  // Currently selected files (key -> file object) and the files in view.
  const selected = new Map();
  let currentFileList = [];

  // --- Helpers ---------------------------------------------------------------
  function fmtSize(bytes) {
    if (bytes === 0) return '0 B';
    if (bytes == null) return '';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(1024));
    return `${(bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
  }

  function fmtDate(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d)) return '';
    return d.toLocaleString();
  }

  function showToast(message, isError) {
    toast.textContent = message;
    toast.className = 'toast' + (isError ? ' toast-error' : '');
    toast.hidden = false;
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => { toast.hidden = true; }, 3500);
  }

  async function api(path, options) {
    const res = await fetch(path, options);
    if (res.status === 401) {
      window.location.href = '/login';
      throw new Error('Not authenticated');
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    return data;
  }

  function setHashPrefix(prefix) {
    const target = '#' + encodeURIComponent(prefix);
    if (window.location.hash !== target) {
      window.location.hash = target;
    } else {
      load(prefix);
    }
  }

  // --- Thumbnails (lazy) -----------------------------------------------------
  // Presign + load each image thumbnail only when it scrolls into view, so a
  // folder of many images doesn't trigger hundreds of requests at once.
  let thumbObserver = null;

  function resetThumbObserver() {
    if (thumbObserver) thumbObserver.disconnect();
    if (!('IntersectionObserver' in window)) {
      thumbObserver = null;
      return;
    }
    thumbObserver = new IntersectionObserver((entries, obs) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        const img = entry.target;
        obs.unobserve(img);
        loadThumb(img);
      });
    }, { rootMargin: '200px' });
  }

  async function loadThumb(img) {
    try {
      const { url } = await api('/api/presign-download?key=' + encodeURIComponent(img.dataset.key));
      img.dataset.fullUrl = url;
      img.src = url;
    } catch (err) {
      showThumbFallback(img);
    }
  }

  function showThumbFallback(img) {
    const icon = document.createElement('span');
    icon.className = 'icon';
    icon.textContent = '📄';
    img.replaceWith(icon);
  }

  function observeThumb(img) {
    if (thumbObserver) thumbObserver.observe(img);
    else loadThumb(img); // no IntersectionObserver: load eagerly
  }

  // --- Lightbox (large image view) -------------------------------------------
  async function openImage(key, name, knownUrl) {
    lightboxTitle.textContent = name;
    lightboxImg.removeAttribute('src');
    lightboxLoading.hidden = false;
    lightbox.hidden = false;
    document.body.classList.add('no-scroll');
    try {
      const url = knownUrl || (await api('/api/presign-download?key=' + encodeURIComponent(key))).url;
      lightboxDownload.href = url;
      lightboxImg.onload = () => { lightboxLoading.hidden = true; };
      lightboxImg.onerror = () => { lightboxLoading.textContent = 'Could not load image'; };
      lightboxImg.src = url;
    } catch (err) {
      lightboxLoading.textContent = err.message || 'Could not load image';
    }
  }

  function closeLightbox() {
    lightbox.hidden = true;
    lightboxImg.removeAttribute('src');
    lightboxLoading.hidden = false;
    lightboxLoading.textContent = 'Loading…';
    document.body.classList.remove('no-scroll');
  }

  // --- Row action menu (dropdown) --------------------------------------------
  // A single shared menu, positioned (fixed) under the clicked trigger so it is
  // never clipped by the scrollable listing container.
  let menuFile = null;
  let menuTrigger = null;

  function toggleRowMenu(file, btn) {
    if (!rowMenu.hidden && menuTrigger === btn) {
      closeRowMenu();
    } else {
      openRowMenu(file, btn);
    }
  }

  function openRowMenu(file, btn) {
    menuFile = file;
    menuTrigger = btn;
    rowMenu.hidden = false; // unhide first so we can measure it
    const r = btn.getBoundingClientRect();
    const mw = rowMenu.offsetWidth;
    const mh = rowMenu.offsetHeight;
    const left = Math.max(8, r.right - mw); // right-align with the trigger
    let top = r.bottom + 4;
    if (top + mh > window.innerHeight - 8) top = Math.max(8, r.top - mh - 4); // flip up if needed
    rowMenu.style.left = left + 'px';
    rowMenu.style.top = top + 'px';
  }

  function closeRowMenu() {
    rowMenu.hidden = true;
    menuFile = null;
    menuTrigger = null;
  }

  // --- Rendering -------------------------------------------------------------
  function renderBreadcrumb(prefix) {
    breadcrumb.innerHTML = '';
    const root = document.createElement('a');
    root.href = '#';
    root.textContent = '🏠 root';
    root.className = 'crumb';
    root.onclick = (e) => { e.preventDefault(); setHashPrefix(''); };
    breadcrumb.appendChild(root);

    const parts = prefix.split('/').filter(Boolean);
    let acc = '';
    parts.forEach((part) => {
      acc += part + '/';
      const sep = document.createElement('span');
      sep.className = 'crumb-sep';
      sep.textContent = '/';
      breadcrumb.appendChild(sep);

      const a = document.createElement('a');
      a.href = '#';
      a.textContent = part;
      a.className = 'crumb';
      const target = acc;
      a.onclick = (e) => { e.preventDefault(); setHashPrefix(target); };
      breadcrumb.appendChild(a);
    });
  }

  function renderListing(data) {
    listingBody.innerHTML = '';
    resetThumbObserver();
    selected.clear();
    const { folders, files } = data;
    currentFileList = files;

    folders.forEach((folder) => {
      const tr = document.createElement('tr');
      tr.className = 'row row-folder';

      tr.appendChild(td('', 'col-check')); // folders aren't selectable

      const nameTd = document.createElement('td');
      nameTd.className = 'col-name';
      const link = document.createElement('a');
      link.href = '#';
      link.className = 'name-link';
      link.innerHTML = `<span class="icon">📁</span>${escapeHtml(folder.name)}`;
      link.onclick = (e) => { e.preventDefault(); setHashPrefix(folder.prefix); };
      nameTd.appendChild(link);
      tr.appendChild(nameTd);

      tr.appendChild(td('', 'col-size'));
      tr.appendChild(td('', 'col-modified'));
      tr.appendChild(td('', 'col-actions'));
      listingBody.appendChild(tr);
    });

    files.forEach((file) => {
      const tr = document.createElement('tr');
      tr.className = 'row row-file';

      const checkTd = document.createElement('td');
      checkTd.className = 'col-check';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.className = 'row-check';
      cb.setAttribute('aria-label', 'Select ' + file.name);
      cb.onchange = () => {
        if (cb.checked) selected.set(file.key, file);
        else selected.delete(file.key);
        tr.classList.toggle('row-selected', cb.checked);
        syncSelectAll();
        updateSelectionUI();
      };
      checkTd.appendChild(cb);
      tr.appendChild(checkTd);

      const nameTd = document.createElement('td');
      nameTd.className = 'col-name';
      const nameWrap = document.createElement('span');
      nameWrap.className = 'name-wrap';

      if (IMAGE_RE.test(file.name)) {
        const img = document.createElement('img');
        img.className = 'thumb';
        img.alt = '';
        img.loading = 'lazy';
        img.dataset.key = file.key;
        img.title = 'Click to view';
        img.onclick = () => openImage(file.key, file.name, img.dataset.fullUrl);
        nameWrap.appendChild(img);
        observeThumb(img);
      } else {
        const icon = document.createElement('span');
        icon.className = 'icon';
        icon.textContent = '📄';
        nameWrap.appendChild(icon);
      }

      const fname = document.createElement('span');
      fname.className = 'fname';
      fname.textContent = file.name;
      nameWrap.appendChild(fname);
      nameTd.appendChild(nameWrap);
      tr.appendChild(nameTd);

      tr.appendChild(td(fmtSize(file.size), 'col-size'));
      tr.appendChild(td(fmtDate(file.lastModified), 'col-modified'));

      const actionsTd = document.createElement('td');
      actionsTd.className = 'actions col-actions';
      const menuBtn = document.createElement('button');
      menuBtn.type = 'button';
      menuBtn.className = 'btn btn-sm actions-trigger';
      menuBtn.setAttribute('aria-haspopup', 'true');
      menuBtn.innerHTML = 'Actions <span class="caret">▾</span>';
      menuBtn.onclick = (e) => { e.stopPropagation(); toggleRowMenu(file, menuBtn); };
      actionsTd.appendChild(menuBtn);
      tr.appendChild(actionsTd);

      listingBody.appendChild(tr);
    });

    const isEmpty = folders.length === 0 && files.length === 0;
    emptyState.hidden = !isEmpty;

    syncSelectAll();
    updateSelectionUI();
  }

  // --- Selection -------------------------------------------------------------
  function updateSelectionUI() {
    const n = selected.size;
    selectionCount.textContent = n === 1 ? '1 selected' : `${n} selected`;
    selectionBar.hidden = n === 0;
  }

  function syncSelectAll() {
    const total = currentFileList.length;
    const n = selected.size;
    selectAllEl.checked = total > 0 && n === total;
    selectAllEl.indeterminate = n > 0 && n < total;
    selectAllEl.disabled = total === 0;
  }

  function setAllSelected(checked) {
    selected.clear();
    listingBody.querySelectorAll('.row-file').forEach((tr) => {
      const cb = tr.querySelector('.row-check');
      if (cb) cb.checked = checked;
      tr.classList.toggle('row-selected', checked);
    });
    if (checked) currentFileList.forEach((f) => selected.set(f.key, f));
    syncSelectAll();
    updateSelectionUI();
  }

  function td(text, cls) {
    const el = document.createElement('td');
    el.textContent = text;
    if (cls) el.className = cls;
    return el;
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }

  // --- Data ------------------------------------------------------------------
  async function load(prefix) {
    currentPrefix = prefix || '';
    renderBreadcrumb(currentPrefix);
    loadingState.hidden = false;
    emptyState.hidden = true;
    try {
      const data = await api('/api/list?prefix=' + encodeURIComponent(currentPrefix));
      renderListing(data);
    } catch (err) {
      showToast(err.message, true);
    } finally {
      loadingState.hidden = true;
    }
  }

  // --- Actions ---------------------------------------------------------------
  function triggerDownload(url, name) {
    const a = document.createElement('a');
    a.href = url;
    if (name) a.download = name;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  async function downloadFile(key, name) {
    try {
      const { url } = await api('/api/presign-download?key=' + encodeURIComponent(key));
      triggerDownload(url, name);
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function deleteFile(file) {
    if (!confirm(`Delete "${file.name}"? This cannot be undone.`)) return;
    try {
      await api('/api/object?key=' + encodeURIComponent(file.key), { method: 'DELETE' });
      showToast(`Deleted ${file.name}`);
      load(currentPrefix);
    } catch (err) {
      showToast(err.message, true);
    }
  }

  // --- Bulk actions (on the current selection) -------------------------------
  async function bulkDownload() {
    const items = [...selected.values()];
    if (!items.length) return;
    // Space out downloads: browsers block a rapid burst of programmatic
    // downloads, so we pause between each one.
    for (let i = 0; i < items.length; i++) {
      const f = items[i];
      try {
        const { url } = await api('/api/presign-download?key=' + encodeURIComponent(f.key));
        triggerDownload(url, f.name);
      } catch (err) {
        showToast(`Failed to download ${f.name}: ${err.message}`, true);
      }
      if (i < items.length - 1) await sleep(800);
    }
    if (items.length > 1) {
      showToast('Your browser may ask permission to download multiple files.');
    }
  }

  async function bulkDelete() {
    const items = [...selected.values()];
    if (!items.length) return;
    if (!confirm(`Delete ${items.length} file${items.length > 1 ? 's' : ''}? This cannot be undone.`)) return;
    let ok = 0;
    const failed = [];
    for (const f of items) {
      try {
        await api('/api/object?key=' + encodeURIComponent(f.key), { method: 'DELETE' });
        ok++;
      } catch (err) {
        failed.push(f.name);
      }
    }
    if (ok) showToast(`Deleted ${ok} file${ok > 1 ? 's' : ''}`);
    if (failed.length) showToast(`Failed to delete: ${failed.join(', ')}`, true);
    load(currentPrefix);
  }

  // Rename: change the filename only, keeping it in the current folder.
  async function renameFile(file) {
    const newName = prompt('Rename file to:', file.name);
    if (newName == null) return;
    const clean = newName.trim();
    if (!clean || clean === file.name) return;
    if (clean.includes('/')) {
      showToast('Name cannot contain "/". Use Move to change folder.', true);
      return;
    }
    const destKey = currentPrefix + clean;
    try {
      await api('/api/move', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sourceKey: file.key, destKey }),
      });
      showToast(`Renamed to ${clean}`);
      load(currentPrefix);
    } catch (err) {
      showToast(err.message, true);
    }
  }

  // Move: pick a destination folder from a dropdown of all folders.
  // Handles one file (from the row menu) or many (from the selection bar).
  let moveItems = [];

  async function openMoveDialog(files) {
    moveItems = Array.isArray(files) ? files : [files];
    if (!moveItems.length) return;
    moveTitle.textContent = moveItems.length === 1
      ? `Move "${moveItems[0].name}"`
      : `Move ${moveItems.length} files`;
    moveFolderSelect.innerHTML = '<option disabled>Loading folders…</option>';
    moveModal.hidden = false;
    document.body.classList.add('no-scroll');
    try {
      const { folders } = await api('/api/folders');
      moveFolderSelect.innerHTML = '';
      addFolderOption('', '/ (root)'); // root option first
      folders.forEach((prefix) => addFolderOption(prefix, '/' + prefix));
      moveFolderSelect.value = currentPrefix; // default to where they are now
    } catch (err) {
      moveFolderSelect.innerHTML = '';
      showToast(err.message, true);
      closeMoveDialog();
    }
  }

  function addFolderOption(value, label) {
    const opt = document.createElement('option');
    opt.value = value;
    opt.textContent = label;
    moveFolderSelect.appendChild(opt);
  }

  function closeMoveDialog() {
    moveModal.hidden = true;
    moveItems = [];
    document.body.classList.remove('no-scroll');
  }

  async function confirmMove() {
    if (!moveItems.length) return;
    const destPrefix = moveFolderSelect.value;
    if (destPrefix === currentPrefix) {
      showToast('Already in that folder.', true);
      return;
    }
    const items = moveItems.slice();
    closeMoveDialog();
    let ok = 0;
    const failed = [];
    for (const item of items) {
      try {
        await api('/api/move', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sourceKey: item.key, destKey: destPrefix + item.name }),
        });
        ok++;
      } catch (err) {
        failed.push(`${item.name} (${err.message})`);
      }
    }
    if (ok) showToast(`Moved ${ok} file${ok > 1 ? 's' : ''} to /${destPrefix}`);
    if (failed.length) showToast(`Failed: ${failed.join(', ')}`, true);
    load(currentPrefix);
  }

  async function createFolder() {
    const name = prompt('New folder name:');
    if (!name) return;
    const clean = name.trim().replace(/^\/+|\/+$/g, '');
    if (!clean) return;
    try {
      await api('/api/folder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prefix: currentPrefix + clean + '/' }),
      });
      showToast(`Created folder ${clean}`);
      load(currentPrefix);
    } catch (err) {
      showToast(err.message, true);
    }
  }

  // --- Uploads ---------------------------------------------------------------
  function addUploadRow(name) {
    uploadsPanel.hidden = false;
    const row = document.createElement('div');
    row.className = 'upload-row';
    row.innerHTML = `
      <div class="upload-name">${escapeHtml(name)}</div>
      <div class="upload-bar"><div class="upload-bar-fill"></div></div>
      <div class="upload-status">Starting…</div>`;
    uploadList.appendChild(row);
    return {
      setProgress(pct) {
        row.querySelector('.upload-bar-fill').style.width = pct + '%';
        row.querySelector('.upload-status').textContent = pct + '%';
      },
      setDone() {
        row.querySelector('.upload-bar-fill').style.width = '100%';
        row.querySelector('.upload-status').textContent = 'Done';
        row.classList.add('upload-done');
      },
      setError(msg) {
        row.querySelector('.upload-status').textContent = 'Failed';
        row.classList.add('upload-error');
        row.title = msg || 'Upload failed';
      },
    };
  }

  function putWithProgress(url, file, onProgress) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', url);
      xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) resolve();
        else reject(new Error(`S3 upload failed (${xhr.status})`));
      };
      xhr.onerror = () => reject(new Error('Network error during upload'));
      xhr.send(file);
    });
  }

  async function uploadFiles(files) {
    if (!files || files.length === 0) return;
    let anySuccess = false;
    for (const file of files) {
      const key = currentPrefix + file.name;
      const row = addUploadRow(file.name);
      try {
        const { url } = await api('/api/presign-upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ key, contentType: file.type || 'application/octet-stream' }),
        });
        await putWithProgress(url, file, row.setProgress);
        row.setDone();
        anySuccess = true;
      } catch (err) {
        row.setError(err.message);
        showToast(`Failed to upload ${file.name}: ${err.message}`, true);
      }
    }
    if (anySuccess) {
      load(currentPrefix);
      setTimeout(() => { uploadsPanel.hidden = true; uploadList.innerHTML = ''; }, 4000);
    }
  }

  // --- Events ----------------------------------------------------------------
  uploadBtn.onclick = () => fileInput.click();
  fileInput.onchange = () => { uploadFiles(Array.from(fileInput.files)); fileInput.value = ''; };
  newFolderBtn.onclick = createFolder;

  document.getElementById('lightboxClose').onclick = closeLightbox;
  document.getElementById('lightboxBackdrop').onclick = closeLightbox;
  document.getElementById('moveConfirm').onclick = confirmMove;
  document.getElementById('moveCancel').onclick = closeMoveDialog;
  document.getElementById('moveBackdrop').onclick = closeMoveDialog;

  // Selection: select-all toggle and bulk action buttons.
  selectAllEl.onchange = () => setAllSelected(selectAllEl.checked);
  document.getElementById('bulkDownload').onclick = bulkDownload;
  document.getElementById('bulkMove').onclick = () => openMoveDialog([...selected.values()]);
  document.getElementById('bulkDelete').onclick = bulkDelete;
  document.getElementById('bulkClear').onclick = () => setAllSelected(false);

  // Row action menu: dispatch the chosen action for the active file.
  rowMenu.addEventListener('click', (e) => {
    const item = e.target.closest('[data-action]');
    if (!item || !menuFile) return;
    const f = menuFile;
    const action = item.dataset.action;
    closeRowMenu();
    if (action === 'download') downloadFile(f.key, f.name);
    else if (action === 'rename') renameFile(f);
    else if (action === 'move') openMoveDialog([f]);
    else if (action === 'delete') deleteFile(f);
  });

  // Close the menu on any outside click, scroll, or resize.
  document.addEventListener('click', () => { if (!rowMenu.hidden) closeRowMenu(); });
  window.addEventListener('scroll', () => { if (!rowMenu.hidden) closeRowMenu(); }, true);
  window.addEventListener('resize', () => { if (!rowMenu.hidden) closeRowMenu(); });

  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!rowMenu.hidden) closeRowMenu();
    else if (!lightbox.hidden) closeLightbox();
    else if (!moveModal.hidden) closeMoveDialog();
  });

  let dragDepth = 0;
  dropZone.addEventListener('dragenter', (e) => {
    e.preventDefault(); dragDepth++; dropHint.classList.add('active');
  });
  dropZone.addEventListener('dragover', (e) => e.preventDefault());
  dropZone.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) dropHint.classList.remove('active');
  });
  dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    dragDepth = 0;
    dropHint.classList.remove('active');
    if (e.dataTransfer && e.dataTransfer.files) {
      uploadFiles(Array.from(e.dataTransfer.files));
    }
  });

  window.addEventListener('hashchange', () => {
    const prefix = decodeURIComponent(window.location.hash.replace(/^#/, ''));
    load(prefix);
  });

  // --- Init ------------------------------------------------------------------
  const initialPrefix = decodeURIComponent(window.location.hash.replace(/^#/, ''));
  load(initialPrefix);
})();
