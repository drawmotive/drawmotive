// One WASM runtime belongs to the page; each opened document owns a fresh native root.
let activeCanvas, runtimeStartup, runtimeAssetBaseUrl, runtimeAssetVersion, resolveRuntimeAsset, resolveRuntimeReady, rejectRuntimeReady;
const browserFontLoads = new Map();
// Verified font bytes wait here until managed code supplies the Skia block they are copied into.
const retainedFonts = new Map();
let fontToken = 0;
const error = (code, message, cause) => Object.assign(new Error(message, cause ? { cause } : undefined), { code });
// Native bridge JSON carries binary values as {"$binary": index} placeholders. Arguments travel
// as Blazor binary interop arrays; results are copied once out of WASM memory by acceptBinary.
const binaryKey = '$binary';
function encodeArguments(value) {
  const binaries = [];
  const json = JSON.stringify(value, (_key, item) => {
    if (!(item instanceof Uint8Array)) return item;
    binaries.push(item);
    return { [binaryKey]: binaries.length - 1 };
  });
  return { json, binaries };
}
const responseBinaries = new Map();
let callSequence = 0;
/** Reserves the result channel of one native call; the caller must release it. */
function beginCall() {
  const callId = ++callSequence;
  responseBinaries.set(callId, []);
  return callId;
}
function decodeResponse(serialized, binaries) {
  return JSON.parse(serialized, (_key, item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item) || !Object.hasOwn(item, binaryKey)) return item;
    const index = item[binaryKey];
    if (Object.keys(item).length !== 1 || !Number.isSafeInteger(index) || !(binaries[index] instanceof Uint8Array))
      throw error('InvalidRuntimeResponse', 'Native response names an unknown binary value.');
    return binaries[index];
  });
}
function current() {
  if (!activeCanvas || activeCanvas.closed) throw error('EditorDisposed', 'The canvas is unavailable.');
  return activeCanvas;
}
function emit(name, payload) { const owner = current(); if (!owner.closing) owner.emit(name, payload); }
function platform(method, args = {}) {
  // Storage/resource replies remain independent of an awaiting document operation.
  try { return Promise.resolve(current().platform(method, args)); }
  catch (failure) { return Promise.reject(failure); }
}
async function loadFontResource(path, url, sha256) {
  const result = await platform('fonts.load', { path, url, sha256 });
  emit('fontCacheStatus', { path, cache: result.cache, ...(result.detail === undefined ? {} : { detail: result.detail }) });
  return result;
}
async function prepareBrowserFont(path, sha256, bytes, pack) {
  if (typeof pack?.family !== 'string' || !pack.family.trim() || typeof pack.weight !== 'string')
    throw error('ResourceUnavailable', 'Font registration requires inventory family and weight metadata.');
  const { family, weight } = pack;
  // Packs share their official family, while verified resource identity owns installation.
  const resourceKey = JSON.stringify([path, sha256]);
  let loading = browserFontLoads.get(resourceKey);
  if (!loading) {
    loading = (async () => {
      try {
        const descriptors = { weight, style: 'normal', display: 'swap' };
        if (pack?.coverage) descriptors.unicodeRange = pack.coverage.map(([first, last]) => 'U+' + first.toString(16).toUpperCase() + (first === last ? '' : '-' + last.toString(16).toUpperCase())).join(', ');
        const face = new FontFace(family, bytes, descriptors);
        await face.load();
        // FontFaces share the WASM font-cache lifetime and survive document close/reopen.
        document.fonts.add(face);
      } catch (failure) { throw error('ResourceUnavailable', 'Required browser font could not load: ' + family, failure); }
    })();
    browserFontLoads.set(resourceKey, loading);
  }
  try { await loading; }
  catch (failure) { if (browserFontLoads.get(resourceKey) === loading) browserFontLoads.delete(resourceKey); throw failure; }
}
globalThis.drawmotiveCanvas = Object.freeze({
  getDrawingId: () => current().drawingId,
  getAssetBaseUrl: () => runtimeAssetBaseUrl,
  getAssetUrl: logical => resolveRuntimeAsset(logical).href,
  // Published hosts declare a drawing resource origin while the SDK owns runtime URLs.
  getResourceBaseUrl: () => document.querySelector('meta[name="drawmotive-editor-resource-base"]')?.content || runtimeAssetBaseUrl,
  getPageAddress: () => globalThis.location?.href ?? null,
  getLanguage: () => document.documentElement?.lang || globalThis.navigator?.language || 'en',
  // The public component initializer runs only after the framework enables dynamic roots.
  runtimeReady: () => resolveRuntimeReady?.(),
  getOptions: () => {
    const options = current().options;
    return JSON.stringify({ textEditing: options.textEditing ?? 'inline', initialEditingEnabled: options.initialEditingEnabled ?? true, licenseKey: options.licenseKey });
  },
  objectDropLayoutChanged: tip => current().container.dispatchEvent(
    new CustomEvent('drawmotive:object-drop-layout', { bubbles: true, detail: tip })),
  routeObjectDrop: async payload => {
    const owner = current();
    owner.objectDropWorker ??= createObjectDropWorker(owner);
    return owner.objectDropWorker.route(payload);
  },
  failed: failure => {
    const owner = current();
    const startupFailure = typeof failure === 'string' ? error('StartupFailed', failure) : failure;
    owner.resolveStartupSettled();
    rejectRuntimeReady?.(startupFailure);
    owner.fail(startupFailure);
  },
  disposed: failure => {
    const owner = current();
    if (failure) owner.rejectDisposed(error('DisposalFailed', failure));
    else owner.resolveDisposed();
  },
  ready: (reference, stateJson) => {
    const owner = current();
    owner.reference = reference;
    // JS relays restoration only; C# owns parsing, signature, origin and time decisions.
    const refresh = () => {
      if (!owner.closing && !owner.closed && owner.reference && document.visibilityState !== 'hidden')
        owner.reference.invokeMethodAsync('RefreshLicense').catch(() => {});
    };
    globalThis.addEventListener('pageshow', refresh);
    globalThis.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    owner.detachRestoration = () => {
      globalThis.removeEventListener('pageshow', refresh);
      globalThis.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
    owner.resolveStartupSettled();
    if (!owner.closing) { const state = JSON.parse(stateJson); owner.emit('ready', { state }); owner.resolveReady(); }
  },
  stateChanged: stateJson => emit('stateChanged', JSON.parse(stateJson)),
  selectionChanged: selectionJson => emit('selectionChanged', JSON.parse(selectionJson)),
  preferencesChanged: preferencesJson => emit('preferencesChanged', JSON.parse(preferencesJson)),
  textEditingRequested: intentionJson => emit('textEditingRequested', JSON.parse(intentionJson)),
  setDarkTheme: dark => { const owner = current(); owner.container.dataset.theme = dark ? 'dark' : 'light'; },
  platform,
  openDocument: () => platform('storage.open').then(() => null),
  readDocumentCheckpoint: () => platform('storage.read'),
  readDocumentJournal: () => platform('storage.journal'),
  readDocumentAssets: hashes => platform('storage.assets.read', { hashes }),
  writeDocumentAssets: assets => platform('storage.assets.write', { assets }).then(() => null),
  commitDocument: batch => platform('storage.commit', { batch }),
  loadFont: async (path, url, sha256, pack) => {
    const result = await loadFontResource(path, url, sha256);
    // All renderers, including color emoji, consume the same verified font bytes.
    await prepareBrowserFont(path, sha256, result.bytes, pack);
    const token = ++fontToken;
    retainedFonts.set(token, result.bytes);
    return [token, result.bytes.length];
  },
  // Synchronous managed import: the memory view is valid only during this call.
  takeFont: (token, view) => {
    const bytes = retainedFonts.get(token);
    retainedFonts.delete(token);
    if (!bytes) throw error('ResourceUnavailable', 'Font bytes are no longer retained.');
    if (view.length === 0) return;
    if (view.length !== bytes.length) throw error('ResourceUnavailable', 'Font block length does not match its bytes.');
    view.set(bytes);
  },
  // Synchronous managed import: the memory view is valid only during this call.
  acceptBinary: (callId, view) => {
    const values = responseBinaries.get(callId);
    if (!values) throw error('InvalidRuntimeResponse', 'Native result arrived for an unknown call.');
    values.push(view.slice());
  },
  getPreferences: async () => JSON.stringify(await platform('preferences.get')),
  updatePreferences: preferencesJson => platform('preferences.update', JSON.parse(preferencesJson)).then(() => null),
});
function loadAsset(tag, attributes) {
  return new Promise((resolve, reject) => {
    const node = document.createElement(tag);
    Object.assign(node, attributes);
    if (tag === 'script') node.setAttribute('autostart', 'false');
    node.onload = resolve;
    node.onerror = () => { node.remove(); reject(error('ResourceUnavailable', 'Could not load canvas asset: ' + (node.src ?? node.href))); };
    document.head.appendChild(node);
  });
}
/** Resolves the release selected by the page for both editor and headless worker startup. */
function createRuntimeAssetResolver(assetBaseUrl, assetPaths = {}) {
  const base = new URL(assetBaseUrl);
  return logical => {
    const original = new URL(logical, base);
    const relative = original.origin === base.origin && original.pathname.startsWith(base.pathname)
      ? original.pathname.slice(base.pathname.length) : '';
    if (!Object.hasOwn(assetPaths, relative)) return original;
    const published = new URL(assetPaths[relative], base);
    const version = published.searchParams.get('v');
    published.search = original.search;
    if (version) published.searchParams.set('v', version);
    published.hash = original.hash;
    return published;
  };
}
function publicationIntegrity(url) {
  const version = url.searchParams.get('v');
  return /^[a-f0-9]{64}$/.test(version)
    ? 'sha256-' + btoa(String.fromCharCode(...version.match(/../g).map(byte => parseInt(byte, 16)))) : undefined;
}
function runtimeResourceLoader(assetUrl) {
  return (type, _name, uri, integrity) => {
    const url = assetUrl(uri);
    if (type === 'dotnetjs') return url.href;
    const publishedIntegrity = publicationIntegrity(url);
    const immutableWasm = !publishedIntegrity && /[.][a-z0-9]{10}[.]wasm$/.test(url.pathname) && !!integrity;
    const revalidate = () => fetch(url.href, { cache: 'no-cache', integrity: integrity || publishedIntegrity });
    if (!immutableWasm) return revalidate();
    // Chromium can store an error body even when SRI rejects it. Revalidate
    // the same fingerprinted URL once so the runtime can escape that cache entry.
    return fetch(url.href, { cache: 'force-cache', integrity }).then(
      response => response.ok ? response : revalidate(),
      error => {
        if (!(error instanceof TypeError)) throw error;
        return revalidate();
      },
    );
  };
}
function startRuntime(assetBaseUrl, assetPaths = {}) {
  const assetVersion = JSON.stringify([assetBaseUrl, assetPaths]);
  if (runtimeStartup) {
    if (runtimeAssetVersion !== assetVersion) throw error('InvalidArgument', 'A page must use one editor asset version.');
    return runtimeStartup;
  }
  runtimeAssetBaseUrl = assetBaseUrl;
  runtimeAssetVersion = assetVersion;
  const assetUrl = createRuntimeAssetResolver(assetBaseUrl, assetPaths);
  resolveRuntimeAsset = assetUrl;
  function bootAsset(logical, attribute) {
    const url = assetUrl(logical), integrity = publicationIntegrity(url);
    return integrity ? { [attribute]: url.href, integrity, crossOrigin: 'anonymous' } : { [attribute]: url.href };
  }
  const rendererReady = new Promise((resolve, reject) => { resolveRuntimeReady = resolve; rejectRuntimeReady = reject; });
  rendererReady.catch(() => {});
  runtimeStartup = (async () => {
    await Promise.all([
      loadAsset('link', { rel: 'stylesheet', ...bootAsset('css/editor-canvas.css', 'href') }),
      loadAsset('link', { rel: 'stylesheet', ...bootAsset('Editor.Client.styles.css', 'href') }),
      loadAsset('script', bootAsset('_framework/blazor.webassembly.js', 'src')),
    ]);
    await Blazor.start({ loadBootResource: runtimeResourceLoader(assetUrl) });
    // Blazor.start starts the async managed entry point without awaiting renderer creation.
    await rendererReady;
  })();
  return runtimeStartup;
}
/** The drop transaction owns one routing request at a time. */
function createObjectDropWorker(owner) {
  const { assetBaseUrl, assetPaths } = owner;
  const entry = resolveRuntimeAsset('js/editor-canvas.js');
  // A Blob entry gives cross-origin SDK and VS Code assets a same-origin worker.
  const blobUrl = entry.origin === new URL(globalThis.location.href).origin ? null
    : URL.createObjectURL(new Blob(['import ' + JSON.stringify(entry.href) + ';'], { type: 'text/javascript' }));
  let worker;
  try { worker = new Worker(blobUrl ?? entry.href, { type: 'module', name: 'drawmotive-object-drop-routing' }); }
  catch (failure) {
    if (blobUrl) URL.revokeObjectURL(blobUrl);
    throw error('ObjectDropRoutingFailed', 'The object drop routing worker could not start.', failure);
  }
  let pending, startup = { assetBaseUrl, assetPaths };
  function close(failure) {
    if (owner.objectDropWorker?.close !== close) return;
    owner.objectDropWorker = undefined;
    if (pending) {
      clearTimeout(pending.timer);
      pending.reject(failure);
      pending = undefined;
    }
    worker.terminate();
    if (blobUrl) URL.revokeObjectURL(blobUrl);
  }
  const fail = message => close(error('ObjectDropRoutingFailed', message));
  worker.onmessage = ({ data }) => {
    if (data?.failure != null) return fail(data.failure);
    if (!pending) return;
    if (!(data?.payload instanceof Uint8Array)) return fail('The object drop routing worker returned invalid data.');
    clearTimeout(pending.timer);
    pending.resolve(data.payload);
    pending = undefined;
  };
  worker.onerror = event => fail(event.message || 'The object drop routing worker failed.');
  worker.onmessageerror = () => fail('The object drop routing worker returned unreadable data.');
  function post(payload) {
    worker.postMessage({ ...startup, payload });
    startup = undefined;
  }
  return {
    close,
    warm() {
      try { post(); }
      catch (failure) { close(failure); }
    },
    route: payload => new Promise((resolve, reject) => {
      if (pending) throw error('ObjectDropRoutingFailed', 'An object drop is already routing.');
      const timer = setTimeout(() => fail('The object drop routing worker stopped responding.'), 120000);
      pending = { resolve, reject, timer };
      try { post(payload); }
      catch (failure) { close(error('ObjectDropRoutingFailed', 'The object drop routing payload could not be sent.', failure)); }
    }),
  };
}
/** Starts Mono in a dedicated worker and binds only the routing export. */
async function loadObjectDropExport(assetBaseUrl, assetPaths) {
  const assetUrl = createRuntimeAssetResolver(assetBaseUrl, assetPaths);
  const { dotnet } = await import(/* @vite-ignore */ assetUrl('_framework/dotnet.js').href);
  const runtime = await dotnet.withResourceLoader(runtimeResourceLoader(assetUrl)).create();
  const exports = await runtime.getAssemblyExports(runtime.getConfig().mainAssemblyName);
  const route = exports.Editor?.Client?.Canvas?.ObjectDropRoutingWorker?.Route;
  if (typeof route !== 'function') throw new Error('The object drop routing export is unavailable.');
  return route;
}
if (typeof DedicatedWorkerGlobalScope !== 'undefined' && globalThis instanceof DedicatedWorkerGlobalScope) {
  let routing;
  globalThis.onmessage = async ({ data: { payload, assetBaseUrl, assetPaths } }) => {
    try {
      routing ??= loadObjectDropExport(assetBaseUrl, assetPaths);
      const route = await routing;
      if (payload === undefined) return;
      const result = route(payload);
      globalThis.postMessage({ payload: result }, [result.buffer]);
    } catch (failure) { globalThis.postMessage({ failure: failure?.message ?? String(failure) }); }
  };
}
function readResponse(owner, serialized, binaries = []) {
  const response = decodeResponse(serialized, binaries);
  if (response.state && !owner.closing) owner.emit('stateChanged', response.state);
  if (response.error) throw error(response.error.code, response.error.message);
  return response.result;
}
async function invokeNative(owner, entry, ...args) {
  const callId = beginCall();
  try {
    const serialized = await owner.reference.invokeMethodAsync(entry, ...args, callId);
    return readResponse(owner, serialized, responseBinaries.get(callId));
  } finally { responseBinaries.delete(callId); }
}
function execute(owner, method, args) {
  const { json, binaries } = encodeArguments(args ?? {});
  return invokeNative(owner, 'ExecuteAsync', method, json, binaries);
}
function svgMime(data) {
  let encoding = 'utf-8';
  if (data[0] === 0xff && data[1] === 0xfe) encoding = 'utf-16le';
  if (data[0] === 0xfe && data[1] === 0xff) encoding = 'utf-16be';
  const text = new TextDecoder(encoding).decode(data);
  if (!text.trimStart().startsWith('<')) return '';
  const root = new DOMParser().parseFromString(text, 'image/svg+xml').documentElement;
  return root.localName === 'svg' && root.namespaceURI === 'http://www.w3.org/2000/svg' ? 'image/svg+xml' : '';
}
/** Supplies an alpha-preserving carrier to the native image pipeline after a decoder rejection. */
async function browserPasteSource(data, requireActive) {
  const blob = new Blob([data], { type: svgMime(data) });
  let bitmap, image, url, canvas;
  try {
    try { bitmap = await globalThis.createImageBitmap?.(blob); }
    catch { /* Browser SVG decoding can require an image element. */ }
    requireActive();
    if (!bitmap) {
      try {
        image = new Image();
        url = URL.createObjectURL(blob);
        image.src = url;
        await image.decode();
      } catch { requireActive(); return null; }
    }
    requireActive();
    const width = bitmap?.width ?? image.naturalWidth;
    const height = bitmap?.height ?? image.naturalHeight;
    if (width <= 0 || height <= 0 || width > 16384 || height > 16384 || width * height > 16777216)
      throw error('InvalidArgument', 'The image dimensions exceed the supported size.');
    canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.drawImage(bitmap ?? image, 0, 0);
    const maxSourceBytes = 16 * 1024 * 1024;
    const encode = (type, quality) => new Promise(resolve => canvas.toBlob(resolve, type, quality));
    let carrier = await encode('image/png');
    requireActive();
    if (!carrier?.size || carrier.size > maxSourceBytes) {
      carrier = await encode('image/webp', 0.8);
      requireActive();
    }
    if (!carrier?.size || carrier.size > maxSourceBytes || !['image/png', 'image/webp'].includes(carrier.type))
      throw error('InvalidArgument', 'The converted image exceeds the supported input size.');
    return new Uint8Array(await carrier.arrayBuffer());
  } finally {
    bitmap?.close();
    if (image) image.removeAttribute('src');
    if (url) URL.revokeObjectURL(url);
    if (canvas) canvas.width = canvas.height = 0;
  }
}
/** Mounts the page's only canvas. Cleanup finishes before another document can open. */
export async function mountCanvas({ container, assetBaseUrl, assetPaths, options, drawingId, platform: platformCallback, emit: emitCallback, signal }) {
  if (activeCanvas) throw error('EditorAlreadyMounted', 'Only one DrawMotive canvas can be mounted on a page.');
  if (signal?.aborted) throw error('Aborted', 'Canvas startup was aborted.');
  const owner = { container, options, drawingId, assetBaseUrl: new URL(assetBaseUrl, document.baseURI).href, assetPaths,
    platform: platformCallback, emit: emitCallback, closing: false, closed: false };
  activeCanvas = owner;
  const requireActive = () => {
    if (activeCanvas !== owner || owner.closing || owner.closed) throw error('EditorDisposed', 'The canvas is unavailable.');
  };
  container.classList.add('drawmotive-canvas-host');
  let root, failure, cleanup;
  const ready = new Promise((resolve, reject) => { owner.resolveReady = resolve; owner.fail = reject; });
  // Observe early managed failures while script startup/root creation is still pending.
  ready.catch(() => {});
  // Aborting public readiness does not cancel Skia's managed module imports.
  // Managed ready/failure signals prove those imports settled before DOM removal.
  const startupSettled = new Promise(resolve => { owner.resolveStartupSettled = resolve; });
  const disposed = new Promise((resolve, reject) => { owner.resolveDisposed = resolve; owner.rejectDisposed = reject; });
  disposed.catch(() => {});
  const abort = () => { failure = error('Aborted', 'Canvas startup was aborted.'); owner.closing = true; owner.fail(failure); };
  signal?.addEventListener('abort', abort, { once: true });
  const disposeRoot = async () => {
    // Delayed ready may install listeners while an aborted mount waits for native startup.
    if (root) await startupSettled;
    owner.detachRestoration?.();
    if (root) {
      await root.dispose();
      // RemoveRootComponent returns before asynchronous component/scope disposal.
      await disposed;
    }
    // Managed disposal drains entered drops, including those waiting to submit their routing snapshot.
    owner.objectDropWorker?.close(error('EditorDisposed', 'The canvas is unavailable.'));
    owner.closed = true;
    owner.reference = null;
    container.classList.remove('drawmotive-canvas-host');
    delete container.dataset.theme;
    if (activeCanvas === owner) activeCanvas = undefined;
  };
  try {
    await startRuntime(owner.assetBaseUrl, assetPaths);
    if (failure) throw failure;
    root = await Blazor.rootComponents.add(container, 'drawmotive-canvas', {});
    await ready;
    if (failure) throw failure;
  } catch (startupFailure) {
    owner.closing = true;
    await disposeRoot();
    throw startupFailure;
  } finally { signal?.removeEventListener('abort', abort); }
  return {
    // The private site loader owns this preparation capability and drains it
    // before native disposal. The public SDK only uses request and dispose.
    compileTextGraph: async (source, newDocument = false) => {
      if (owner.closing || owner.closed) throw error('EditorDisposed', 'The canvas is unavailable.');
      // Only this canvas can reuse its routing worker when the prepared graph is pasted.
      if (!newDocument && !owner.objectDropWorker) {
        try {
          owner.objectDropWorker = createObjectDropWorker(owner);
          owner.objectDropWorker.warm();
        } catch { /* Canvas compilation also works in hosts without Worker support. */ }
      }
      return invokeNative(owner, 'CompileSiteTextGraphAsync', source, newDocument);
    },
    present: async action => {
      if (owner.closing || owner.closed) throw error('EditorDisposed', 'The canvas is unavailable.');
      return invokeNative(owner, 'PresentSiteDrawingAsync', action);
    },
    renderPrintDrawing: () => {
      requireActive();
      return owner.reference.invokeMethod('RenderSitePrintDrawing');
    },
    request: async (method, args) => {
      requireActive();
      if (method !== 'pasteImage') return execute(owner, method, args);
      try { return await execute(owner, method, args); }
      catch (failure) {
        if (failure.code !== 'UnsupportedImageFormat') throw failure;
        requireActive();
        const data = await browserPasteSource(args.data, requireActive);
        requireActive();
        if (!data) throw failure;
        return execute(owner, method, { ...args, data });
      }
    },
    dispose: () => {
      if (cleanup) return cleanup;
      // The SDK drains its document operations before requesting native disposal.
      cleanup = (async () => {
        if (owner.closed) return;
        await execute(owner, 'dispose', {});
        owner.closing = true;
        await disposeRoot();
      })().catch(failure => { cleanup = undefined; throw failure; });
      return cleanup;
    },
  };
}
