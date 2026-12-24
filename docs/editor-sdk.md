# Editor SDK guide and API reference

This guide covers the public standalone `@drawmotive/editor` SDK: canvas mounting, local documents, semantic editing functions, events, browser services and lifecycle. Authentication, analytics, business requests and private site synchronization belong to the embedding application. There is no public synchronization API or `sendCommand` API.

**Architecture:** one active canvas is supported per page. Blazor mounts directly in the host DOM and persists for the page lifetime. Each opened document has a fresh native scope. This branch is a staging candidate; npm publication remains separate.

The canvas-only source API, top-level text policy and generated scene APIs require the matching native runtime built from the companion source revision. The committed generated assets carry that source snapshot's exact producer and are exercised by the default browser suite. The diagrams site also builds a committed-source candidate without publishing npm packages. Source snapshots do not change the frozen formal release target; publication requires a separately prepared matching release.

Upgrading from the former chrome API removes the public React/style exports, ui creation option, onUiChanged(), invokeAction() and setActionState(). Hosts own their web controls and actions; native text policy moves from ui.textEditing to textEditing.

The authoritative declarations are [core.d.ts](../src/core.d.ts). Only package export paths listed below are supported imports.

## Contents

- [Entry points and installation](#entry-points-and-installation)
- [Mounting recipes](#mounting-recipes)
- [Creation options](#creation-options)
- [Licensing and native branding](#licensing-and-native-branding)
- [Document and snapshot API](#document-and-snapshot-api)
- [Selection and editing API](#selection-and-editing-api)
- [Text editing](#text-editing)
- [Clipboard recipes](#clipboard-recipes)
- [State and events](#state-and-events)
- [Preferences, fonts and Workers](#preferences-fonts-and-workers)
- [Errors and lifecycle](#errors-and-lifecycle)
- [How JS interoperates with the engine](#how-js-interoperates-with-the-engine)
- [Integration checklist](#integration-checklist)

## Entry points and installation

| Import | Exports / behavior |
| --- | --- |
| @drawmotive/editor | createEditor, EditorError; mounts the native canvas only |
| @drawmotive/editor/browser | Alias of the default browser canvas entry |
| @drawmotive/editor/core | Same canvas API, retained for existing core consumers |

All entries retain native grips and inline text input. React/Mantine web controls and styles are owned by the embedding application. There is no public React/style, Node.js or Worker visual-editor entry.

For a matching released package:

```bash
npm install @drawmotive/editor
npx drawmotive-copy-assets public/editor
```

```json
{
  "scripts": {
    "predev": "drawmotive-copy-assets public/editor",
    "dev": "vite",
    "prebuild": "drawmotive-copy-assets public/editor",
    "build": "vite build"
  }
}
```

Serve assets over HTTP(S), with `.wasm` served as `application/wasm`. Use a secure browser context, such as HTTPS or localhost, for browser storage and clipboard capabilities. A static host is sufficient; a login session and DrawMotive server are not prerequisites.

`assetBaseUrl` selects the runtime/font asset base. Bundled hosts should always supply it, including any deployment subpath. Document/resource Worker URLs are resolved from the package modules by default; the asset-copy command copies the generated runtime, not a separately relocated copy of `dist/workers`. See [Worker relocation](#worker-relocation).

## Mounting recipes

### Canvas in any browser application

The host owns its sized container and web controls:

```javascript
import { createEditor } from '@drawmotive/editor';
const editor = await createEditor({ container, assetBaseUrl: '/editor/' });
await editor.replaceTextGraph('A -> B');
await editor.fitViewport();
rectangleButton.addEventListener('click', () => void editor.setTool('rectangle').catch(reportError));
const stop = editor.onStateChanged(state => { undoButton.disabled = !state.canUndo || state.busy; });
// When the host component closes:
stop();
await editor.dispose();
```

rectangleButton, undoButton and reportError belong to the host. React hosts can create the same canvas in an effect and await its disposal before starting a successor. The SDK provides no React component or Mantine stylesheet.

### Minimal canvas, custom controls or read-only preview

```javascript
import { createEditor } from '@drawmotive/editor/core';

const editor = await createEditor({
  container,
  assetBaseUrl: '/editor/',
  textEditing: 'disabled',
});
await editor.replaceDocument(raw);
await editor.fitViewport();
```

Here container and raw are host-provided values. This configuration disables native text input while retaining canvas manipulation, selection feedback and grips. Use textEditing: 'inline' to retain native inline editing. For a read-only preview, also call await editor.setEditingEnabled(false) after loading. Host loading, document replacement and export remain available in that mode.

### Reopen a local document or switch documents

Persistent mode uses the pair `(namespace, documentId)` on the browser origin. Recreate an editor with the same pair to reopen it. Do not call `replaceTextGraph`, `replaceDocument` or `clearDocument` on every mount, because those calls replace the stored document.

One runtime owns one logical document. Switching to another document means awaiting `dispose()` and creating another instance with a new identity. A persistent document has one writer lease across tabs/instances; a second concurrent writer fails with `StorageConflict`, including a second editing-disabled instance. Use a separate memory instance populated from a snapshot when an independent preview is needed.

`namespace` is an opaque local partition, not a credential. Supply an account-specific namespace from an authenticated App when necessary, then dispose the old instance on account changes. There is no public database/table API, local-document listing API or delete-from-database API. `clearDocument()` creates an empty document under the same identity; it does not delete its storage record.

## Creation options

All public entries use EditorCreateOptions. Unknown keys and invalid values are rejected.

| Option | Value / default | Purpose |
| --- | --- | --- |
| `container` | Required `HTMLElement` for imperative creation | Owns only the native canvas |
| `assetBaseUrl` | HTTP(S) string or URL; defaults relative to the SDK's generated assets | Runtime and font resource base; supply explicitly in bundles |
| `licenseKey` | Optional raw string | Deployment key verified by native code against the actual page origin |
| `title` | `DrawMotive diagram editor` | Accessible canvas label |
| textEditing | inline (default), external or disabled | Native text-input policy |
| `persistence` | Defaults to `{ mode: 'memory' }` | Temporary document or persistent identity |
| `workerFactory` | Optional `(url, options?) => Promise<{ worker, dispose() }>` | Host-specific Worker construction and cleanup |
| `workerUrls` | Optional `{ document?: string \| URL, resource?: string \| URL }` | Relocate the two self-contained packaged Workers |
| `signal` | Optional `AbortSignal` | Cancel creation; does not cancel later editor commands |
| `startupTimeoutMs` | `120000`, finite and positive | Runtime initialization deadline |
| `disposeTimeoutMs` | `5000`, finite and positive | Explicit disposal cleanup deadline |

Persistence configuration is either `{ mode: 'memory', namespace?, documentId? }` or `{ mode: 'persistent', namespace, documentId }`. Persistent identities must be nonempty strings. Memory mode keeps the document temporary, but fonts may still use OPFS and preferences still use localStorage.

## Licensing and native branding

The entire package is MIT and every editing feature is free for personal and commercial use. The native canvas displays `powered by drawmotive.com` by default. The optional official removal service costs **US$1,000 per site per year**; contact [mason@drawmotive.com](mailto:mason@drawmotive.com). This service does not restrict MIT modification or redistribution rights or make payment legally required to modify MIT code. See the [Editor licensing guide](https://textgraph.dev/editor/licensing).

```javascript
const editor = await createEditor({
  container,
  assetBaseUrl: '/editor/',
  licenseKey: deploymentLicenseKey,
});
const status = await editor.getLicenseStatus();
// { state: 'free', reason?: string } or { state: 'licensed', expiresAt?: string }
```

All default, browser and core entries accept the same optional key. JS forwards it unchanged; C#/WASM verifies it and paints the branding. `getLicenseStatus(): Promise<EditorLicenseStatus>` reads an immutable native snapshot with `state: 'free' | 'licensed'`, optional `reason` and optional UTC ISO `expiresAt`. It exposes no key or merchant identity. Licensing does not change document health, revisions or preferences. Recreate and await disposal of the old instance to replace a deployment key; there is no mutable licensed flag.

Free reasons are `missing`, `invalid`, `expired`, `notYetValid`, `siteMismatch`, `unsupportedHost` and `verificationUnavailable`. Missing, invalid, expired or unsupported keys retain branding while editing, import, persistence, history, clipboard and export continue to work. Raw documents, PNG, SVG, embedded documents and copied images remain unbranded and contain no license data.

A site covers one explicitly listed production origin plus named aliases and development/staging origins. Paths, documents, instances and users have no separate fee. Complete normalized scheme/host/port origins must match; asset/CDN origins, unlisted subdomains and suffix matches do not qualify. List localhost development origins explicitly. Standard HTTPS browser embeds are the initial paid scope; VS Code and shared-origin Forge embeds remain fully functional and branded.

DrawMotive issues signed keys with local operator tooling backed by Azure Key Vault. Runtime validation is offline, without activation or a license server, once runtime resources are available. Validity is checked against the local clock, including during a running session and on page restoration; expiry restores branding without changing the document. Offline validation cannot provide immediate revocation or a trustworthy remote clock. Keep existing dependency and font notices.

Use a matching SDK and native runtime containing these APIs; previously generated runtime assets do not acquire licensing support from a JS upgrade alone.

## Document and snapshot API

Unless stated otherwise, commands return promises. Await dependent operations. Raw documents, selection payloads and revision strings are opaque.

| Function | Result and semantics |
| --- | --- |
| `replaceDocument(raw: Uint8Array)` | Validates editable document bytes, replaces content and resets selection/history |
| `replacePngDocument(png: Uint8Array)` | Opens complete PNG file bytes containing an embedded editable document |
| `replaceTextGraph(source: string)` | Compiles TextGraph into a replacement document |
| `clearDocument()` | Replaces with an empty document and resets history |
| `retryPersistence()` | Explicitly confirms/retries a retained identical local storage batch after an uncertain receipt; does not repeat the edit |
| `exportSnapshot(options)` | Returns `EditorSnapshot` containing requested formats from one revision |
| `fitViewport(options?)` | Fits document content without changing its revision |
| `setEditingEnabled(enabled: boolean)` | Controls user edits and JS history operations |
| `undo()` / `redo()` | Applies local history; revisions may advance |
| `setTool(tool)` | Activates `select`, `arrow`, `rectangle`, `ellipse`, `diamond` or `text` |
| `zoom(direction)` | Display-only `in`, `out` or `reset` |
| `setSketchyMode(enabled: boolean)` | Changes document sketch appearance through an undoable transaction |

Invalid imports preserve the current document. Operations requiring an idle document reject unfinished gestures/text input rather than silently cancelling them. TextGraph-to-canvas is one-way: canvas edits do not rewrite TextGraph source; calling `replaceTextGraph()` again replaces prior edits. There is no public incremental TextGraph merge or mutable scene-object API.

### Export options and return values

```javascript
const snapshot = await editor.exportSnapshot({
  formats: ['raw', 'png', 'svg'],
  png: { embedDocument: true },
  render: { scale: 2, maxWidth: 1920, padding: 10, roundSvgNumbers: true },
});
```

| Option | Meaning |
| --- | --- |
| `formats` | Required nonempty list of distinct `raw`, `png`, `svg` |
| `png.embedDocument` | Default `false`; embed the editable document in the PNG from this same revision |
| `render.scale` | Default `1`; finite, positive requested raster scale |
| `render.maxWidth` | Optional finite, positive width limit |
| `render.padding` | Default `10`; finite, nonnegative padding |
| `render.roundSvgNumbers` | Optional boolean controlling SVG number rounding |
| `render.dark` | Optional boolean: `true` renders the native dark palette, `false` renders light; omission follows the editor palette. Affects PNG/SVG only and preserves document, history and preferences. |

PNG options require `png` in `formats`. Raw-only export does not render. The result always includes `revision`; requested outputs are `raw` (`Uint8Array`), `svg` (string), and `png` (`{ bytes, width, height, scale, displayWidth, displayHeight }`, where `bytes` is the complete PNG file as a `Uint8Array`). Unrequested outputs may be null or absent. PNG dimensions are pixels; display dimensions are logical dimensions. Use returned scale/dimensions rather than assuming an uncapped render size.

For download, wrap `snapshot.png.bytes` in a `Blob` of type `image/png`. For reopening, pass `snapshot.png.bytes` to `replacePngDocument`. Ordinary PNG images without the embedded document are rejected; this is not an image-placement API. Hosts write the complete exported bytes without implementing PNG metadata chunks themselves.

`fitViewport({ padding?, minScale?, maxScale? })` defaults to `60`, `0.2`, `1`; padding must be nonnegative and scales positive with `minScale <= maxScale`. It adjusts only the view.

### Saving and dirty state

Local persistence and external saving are separate. Persistent mode commits local editing data automatically; a host file or server save starts with an exported snapshot. Confirm the snapshot's revision only after the external write succeeds.

```javascript
let lastSavedRevision = null;
let saving = false;

async function save(editor, writeSnapshot) {
  if (saving) return;
  saving = true;
  try {
    const snapshot = await editor.exportSnapshot({ formats: ['raw'] });
    await writeSnapshot(snapshot); // Host-owned storage; reject on failure.
    lastSavedRevision = snapshot.revision;
    const current = await editor.getState();
    return current.health === 'healthy' && current.revision === lastSavedRevision;
  } finally {
    saving = false;
  }
}
```

The boolean reports whether that exact saved revision is still current. Edits may occur while the write is pending, so a successful write need not make the editor clean. Track revisions per instance/document, serialize external writes per document, and re-evaluate dirty UI from state changes. Do not compare revision strings across instances or parse their contents. Undo can conservatively produce a new revision even when content resembles an earlier save. A debounced autosave should respect `busy`, retain failed saves, and schedule the latest dirty revision after an in-flight save; it must not clear newer edits on an older acknowledgment.

## Generated scene model and batch editing

The document API exposes generated values from scene metadata and every live graphics item's persisted model. It does not maintain a separate command or DTO for each property. Native model additions appear in the model and schema automatically; runtime services, caches and CRDT clocks are excluded.

| Function | Result / arguments |
| --- | --- |
| `getScene()` | `Promise<EditorSceneSnapshot>`: revision, metadata and all live items |
| `editScene(edit)` | Validates and commits one batch as one document transaction and one Undo step |
| `getSelection()` | `Promise<EditorSelectionSnapshot>`: observed revision, selection token, selected items and screen anchor |
| `deleteSelection(token)` | Deletes the validated selection through the engine |
| `beginTextEditing(targetItemId?)` | Begins text input for an explicit item or the selected target |
| `applyText(token, targetItemId, content)` | Commits host-supplied text without entering inline input |
| `copySelection(token)` | Returns opaque `{ version: 2, data: Uint8Array }` |
| `pasteSelection(payload, { x, y })` | Clones/remaps the opaque graph through the engine; returns the pasted selection |
| `pasteImage(data, { x, y })` | Inserts encoded image file bytes (`Uint8Array`) as a self-contained image; returns the pasted selection |
| `setNodeImage(token, revision, itemId, data)` | Sets or removes the image of an eligible selected node and returns the updated selection |

Selection transfer payloads use version `2`, and system clipboard text uses the `drawmotive/selection:2` envelope. Version `1` payloads and envelopes are rejected. The selection token version is an independent counter.

### Groups and object navigation

Use getGroupContext() for guarded selection eligibility. Pass { includeObjects: true } to also retrieve the object rows and valid destination IDs. Each row describes an object, its direct parent and its canvas bounds. A null destination represents the drawing.

Pass the captured guard to selectObjects(ids, guard), createGroup(guard) or ungroup(guard, detach). Check connectorCount before ungrouping. A frame with attached connectors requires explicit detachment consent. The native operation preserves their displayed endpoint locations, switches the affected connectors to straight routing and clears their waypoints.

previewGroupPlacement({ guard, destinationId, offset }) evaluates a canvas-relative offset in CSS pixels. It returns prospective object bounds, destination bounds and a validity result without editing the drawing. Call commitGroupPlacement with a valid candidate to translate and reparent in one transaction. Reopen the operation if its selection or revision has changed.

### Discover objects, properties and operations

`getScene()` returns `{ revision, metadata: { type, model, schema }, items: [{ id, type, model, schema }] }`. Each `model` is a detached JSON object, not a mutable reference to the C# object. SDK results are deeply immutable. Modifying a snapshot never edits the document; call `editScene` to commit changes.

A schema contains `type`, `properties` and `operations`. Each property describes `name`, `kind`, `writable`, `nullable`, optional enum `values` and optional nested `properties`. Operation descriptors contain the generated camel-case `name` and ordered parameter names. Use these descriptors to build an inspector without an SDK property whitelist.

```javascript
const scene = await editor.getScene();
console.log(scene.metadata.model.title, scene.metadata.schema.properties);
for (const item of scene.items) {
  console.log(item.id, item.type, item.model, item.schema.operations);
}
```

Property names use camel case. Enums use native names, such as `"Solid"` or `"Orthogonal"`. Signed and unsigned 64-bit integers use decimal strings to preserve precision. Persisted style colors are scalar decimal strings: nonnegative values encode unsigned ARGB, and negative values identify theme roles. Font sizes, stroke widths and corner radii are integer thousandths of a drawing unit; negative values identify theme roles. Font families are strings, with an empty string following the theme. Vectors use `{ x, y }`. Arrays are replaced as a complete leaf value. A nested tracked object is patched through its existing children, preserving their identity. Unsupported value types and lifecycle-sensitive state remain readable where possible and explicitly read-only. Read the schema before building generic controls: IDs, ownership, tombstones, group membership and derived routing geometry are not ordinary writable properties.

### Batch contract

`editScene` accepts `{ revision, description, changes, token? }`. Every change has a `path: string[]` and optional `itemId`. Omitting `itemId` targets scene metadata; providing an ID targets any existing live item, including one outside the current selection.

| Operation | Shape |
| --- | --- |
| Set a property | `{ itemId?, path, value, op?: 'set' }` |
| Remove a dictionary entry | `{ itemId?, path, op: 'remove' }` |
| Call an advertised model operation | `{ itemId?, path: [operationName], op: 'call', arguments: [...] }` |

The complete batch is validated against detached staged targets before any live mutation, then checked again under the transaction lock. Invalid paths, types, enum values, read-only writes or operation arguments reject the whole batch. No partial edits, history entry or document clock update is produced by a validation rejection. C# owns tracked setters, history, text measurement, spatial indexes, grips, connector routing and repaint. JavaScript sends one request for the entire edit; it does not hold a native transaction open across calls.

Use the opaque `revision` from the snapshot that produced your edit. `StaleRevision` rejects outdated values or edits for a replaced document. After an edit, obtain a fresh scene or selection before preparing the next dependent batch. Do not parse revisions or silently retry an edit against a newer document. A `token` is optional; selection-based controls should supply the token they displayed to reject reselection with `StaleSelection`. `EditorBusy` means an active interaction must finish first. Structured errors remain `EditorError` values. Uncertain persistence retains the explicit fault/retry behavior described above; validation guarantees do not promise storage rollback after an unknown durable receipt.

### Change scene metadata and several objects together

```javascript
const scene = await editor.getScene();
const item = scene.items.find(item => item.id === targetItemId);
if (!item) throw new Error('The target item is unavailable.');
await editor.editScene({
  revision: scene.revision,
  description: 'Move object and update diagram',
  changes: [
    { itemId: item.id, path: ['data', 'transformation', 'translation'], value: { x: 200, y: 120 } },
    { itemId: item.id, path: ['xData', 'custom:label'], value: 'Reviewed' },
    { path: ['title'], value: 'Architecture overview' },
    { path: ['style'], value: 1 }, // 0: normal; 1: sketchy
  ],
});
```

A direct property edit changes the persisted value. For domain operations, use an advertised model method: a group's `setTranslation({ x, y })` also moves its descendants, while changing `data.transformation.translation` changes the group's frame. Connector waypoints and routed endpoints are derived output; move a line through its canonical attachments or advertised operations. Method availability is discovered from the object's schema.

### Style a validated selection

```javascript
const selection = await editor.getSelection();
const shapes = selection.items.filter(item => item.capabilities.fill);
if (shapes.length) {
  await editor.editScene({
    revision: selection.revision,
    token: selection.token,
    description: 'Change fill color',
    changes: shapes.map(item => ({
      itemId: item.id,
      path: ['data', 'paintStyle', 'fillColor'],
      value: item.resolved.themeValues.colors.PrimaryFill,
    })),
  });
}
```

Each appearance value occupies one leaf: assign either a theme token or an explicit value to that same path. Read native role tokens from `item.resolved.themeValues`: `colors`, `fontSizes`, `lineWidths` and `corners` contain the available roles, and `scale` is `1000`. For example, `fontSizes.Body` restores the body font size, and `lineWidths.Normal` selects the normal theme stroke. An explicit 16-unit font size is `16000`; an explicit opaque red color is the decimal string `"4294901760"`. Null does not reset these scalar leaves.

Groups use the same `data.paintStyle.fillColor` and `data.paintStyle.color` tokens as nodes. The title band follows the fill. The title text follows the border with a contrast adjustment against the band. Editing either color leaves the stored title data unchanged.

### Use model operations and dictionaries

```javascript
const scene = await editor.getScene();
const group = scene.items.find(item => item.id === groupId);
if (group?.schema.operations.some(operation => operation.name === 'resetTitleStyle')) {
  await editor.editScene({
    revision: scene.revision,
    description: 'Restore title and remove annotation',
    changes: [
      { itemId: group.id, op: 'call', path: ['resetTitleStyle'], arguments: ['All'] },
      { itemId: group.id, op: 'remove', path: ['xData', 'custom:label'] },
    ],
  });
}
```

Groups support `resetStyle(property)` and `resetTitleStyle(property)`. Connectors support `setRoutingMode(mode)`, `setEndpointBoundary(start, boundaryId)`, `disconnectStart()` and `disconnectEnd()`. Some items also support `toggleCornerRadius()` and `setTranslation(position)`. Pass all declared arguments, including explicit nulls. Group style reset values are `All`, `Border`, `Body`, `Line`, `Corners` and `Opacity`. Title reset values are `All`, `Color`, `Size`, `Weight`, `Slant` and `Alignment`.

Endpoint styles use integers `0` none, `1` simple arrow, `2` filled arrow, `3` open arrow, `4` circle and `5` diamond. Endpoint boundary operations retain the current owner and accept IDs advertised in that endpoint's `boundaryIds`; they are not a general connect-to-any-object API.

### Selection observations

`EditorSelectionSnapshot` contains `revision`, `token`, `items` and nullable `anchor`. A token contains opaque `session` and numeric `version`; reselection can invalidate it even when the IDs are unchanged. Keep the token associated with the control shown to the user.

Each selected item exposes its generated `model`, small `resolved` presentation values, `id`, `kind`, `bindingItemId`, `textId`, `screenBounds`, capabilities and optional `text`/`boundText`/`startAttachment`/`endAttachment`. Kinds are `Shape`, `Line`, `Group`, `IndependentText` and `BoundText`. Capabilities report `stroke`, `fill`, `cornerRadius`, `editText`, `text`, `verticalTextAlignment`, `line`, `connectorRouting`, `group` and `groupTitle`. `resolved` contains the effective corner radius, effective font style for text (with `size` in drawing units), and native `themeValues` tokens. The UI aggregates mixed values for each property across the selection.

`resolved.nodeImage` is a boolean for eligible image owners and is absent on older runtimes. Pass the displayed selection's token and revision, the selected node ID, and encoded file bytes (`Uint8Array`) to `setNodeImage`. Pass `null` to remove its image. Native code rejects stale selections and revisions. The command keeps the node ID, geometry and caption.

Attachment observations contain `{ attachment: { kind, ownerId, boundaryId }, boundaryIds, unresolved }`. `routingUnavailable` reports unresolved routing failure. Screen anchors remain native observations, so custom controls do not need to reconstruct canvas geometry.

### Coordinates

Paste positions are **drawing/model coordinates**, with X right and Y down. `screenBounds`, selection `anchor` and text-edit-intent bounds are **canvas-local CSS screen coordinates**, also Y down. They are not page coordinates and are not directly usable as paste positions. A custom overlay must account for canvas/host offsets and CSS transforms. The SDK currently has no exported page-to-model conversion helper; do not pass raw `clientX/clientY` to paste.

## Text editing

| `textEditing` | Behavior |
| --- | --- |
| `inline` | Default; DContentEditable handles browser text input/IME inside the canvas |
| `external` | Emits `textEditingRequested`; the host supplies its own form and submits through `applyText` |
| `disabled` | Disables initiating text input; does not disable every document command |

All policies work independently of toolbar visibility. Existing text still renders. The SDK keeps native inline input to avoid requiring an external rich-text component.

For external input, `textEditingRequested` supplies `{ targetItemId, textId, content, screenBounds }`. `textId` may be null for new bound text or a new detached placement. Use `targetItemId` exactly as supplied; obtain and retain the selection token for that interaction. The following assumes `openTextForm` is a host-owned form returning a string or `null` for cancellation, and `reportError` is host error UI:

```javascript
const stopText = editor.onEvent('textEditingRequested', intent => {
  void (async () => {
    const selection = await editor.getSelection();
    const content = await openTextForm(intent.content);
    if (content !== null && editor.lifecycle === 'ready') {
      await editor.applyText(selection.token, intent.targetItemId, content);
    }
  })().catch(reportError);
});
```

Prevent overlapping forms and close them when the instance closes or the target becomes invalid. Handle `StaleSelection`/`InvalidTarget` by asking the user to select or reopen the target. Closing the form without `applyText` leaves existing content unchanged. Empty text can discard a new detached placement. There is no public generic inline commit/cancel method; the inline DOM owns that interaction.

## Keyboard shortcuts

The SDK installs no web shortcut matcher. Hosts own shortcut policy and focus/IME filtering. Native inline text retains browser input behavior. Bind the named editing methods to the host's controls or keyboard handlers, and release held input when focus or ownership ends.

Custom hosts can call `cancelInteraction()`, `beginPan()` (returns whether pan was acquired), `endPan()`, `repeatLastTool()` and `updateInteractionModifiers({ alt, shift })`. These carry semantic intent rather than keyboard events. Release an acquired pan and clear held modifiers when input ownership ends.

## Clipboard recipes

`copySelection`/`pasteSelection` exchange an opaque selection graph through explicit function arguments. They do not touch the OS clipboard. This is useful for host-controlled transfer between instances:

```javascript
const selection = await sourceEditor.getSelection();
const payload = await sourceEditor.copySelection(selection.token);
await destinationEditor.pasteSelection(payload, { x: 120, y: 80 });
```

C# owns object cloning, ID/reference remapping, bound labels, connectors and the paste transaction. JS must not decode or alter the graph to recreate these semantics.

| Function | Behavior |
| --- | --- |
| `copyToClipboard(token, { system? })` | Always updates the instance-local internal buffer on successful graph capture; `system` defaults to `true` |
| `pasteFromClipboard(position?, { source? })` | `source` is `auto` (default), `system` or `internal`; omitted position uses the native canvas pointer in model coordinates |

Copy returns `{ internal: true, system: 'written' \| 'denied' \| 'unavailable' \| 'skipped' }`. A denied system write can still leave a successful internal copy. The internal buffer is per instance, survives neither disposal nor reload, and is not a document snapshot.

`internal` never reads the system clipboard. `system` requires a successful system read containing a DrawMotive selection or supported image. `auto` tries the system first and uses the internal buffer when system access is unavailable/denied. A successful read of unrelated content reports `ClipboardFormatUnsupported`; it never resurrects an older internal copy. Arbitrary text paste is not implemented by these selection APIs.

Where `navigator.clipboard.read()` is available, paste reads rich items and prefers a valid versioned DrawMotive graph over accompanying pixels, including a graph in a different item. Malformed or unsupported graph envelopes reject rather than flatten into an image. Otherwise, external `image/*` bytes become self-contained image objects, even when accompanied by unrelated text. Image representations retain the provider's advertised order, so an earlier JPEG is preserved when a PNG alternative is also available. Native decoding determines supported formats. Browsers exposing only `readText()` retain graph-only paste.

Hosts can also call `pasteImage(imageBytes, { x, y })` without accessing the system clipboard. Pass the encoded image file as a `Uint8Array`. Native decoding validates image data before changing selection or history; image insertion uses the document queue and returns `EditorSelectionSnapshot`. The image begins at its intrinsic pixel dimensions in drawing/model coordinates and supports selection, movement, resizing, rotation, Undo, persistence and graph copy. Resizing the drawing object retains its stored pixels.

Native insertion preserves the exact original encoded bytes for every supported format, including JPEG, PNG and WebP, when they fit the 4,000,000-byte resource limit. Only oversized inputs are resized; JPEG encoding uses quality 80. Source input is limited to 16 MiB, 16384 pixels per side and 16777216 total pixels. An unavailable native decoder reports `UnsupportedImageFormat`; only that error permits browser decoding and conversion to the smaller of PNG and JPEG at quality 0.8. The browser tries bitmap decoding, then an Image element where needed for SVG. If neither browser decoder supports the source, paste rejects with `UnsupportedImageFormat`. Malformed native-recognized data never enters browser conversion. Conversion and native retry remain in the same queued operation with the original placement.

Validated encoded bytes become immutable resources in the same document/account persistence scope. The image transaction contains a SHA-256 reference to those exact bytes rather than the pixels. Resources commit atomically with their referencing history and remain available after offline reload, Undo and Redo. Graph copies and raw or embedded-PNG document exports include the resources so they remain self-contained.

The pasted selection transaction, including image references, other pasted objects and derived changes, must fit the existing 1 MiB document transaction limit. Oversized transactions reject with `SelectionTooLarge` before changing the document, history or selection, and the editor remains usable. Reduce selection content before retrying. Raster resource limits apply independently of that transaction limit.

Invoke system operations directly from a browser user gesture. Keep the current token from selection notifications so that you do not await another operation before initiating privileged clipboard access:

```javascript
let currentSelection;
const stopSelection = editor.onEvent('selectionChanged', value => { currentSelection = value; });
const initialSelection = await editor.getSelection();
currentSelection ??= initialSelection;

copyButton.addEventListener('click', () => {
  void editor.copyToClipboard(currentSelection.token).catch(reportError);
});
pasteButton.addEventListener('click', () => {
  void editor.pasteFromClipboard({ x: 120, y: 80 }, { source: 'system' }).catch(reportError);
});
```

Here `copyButton`, `pasteButton` and `reportError` belong to the host. The helper starts a promise-backed `ClipboardItem` write or a clipboard read during the gesture where supported; browser permissions and fallback behavior still vary. In-app copy/paste can explicitly use `{ system: false }` and `{ source: 'internal' }`. Host shortcuts and menus can use this JS clipboard service. Native inline text retains browser text copy/paste.

Each editor keeps its own opaque internal copy in JS. Paste snapshots that fallback when invoked; a newer copy cannot replace an earlier pending paste. When no position is supplied, paste starts system access first and immediately requests the native model-space pointer position, preserving placement while permission handling is pending. Disposal immediately clears and retires the clipboard, including both deferred MIME providers and pending pastes. The C# transfer service retains no clipboard buffer; it freezes the closed graph and displayed line geometry into bytes, then remaps identities and applies placement and transactions on insertion.

Where `ClipboardItem` is supported, system copy writes one item with `image/png` and `text/plain`. Other applications can consume the PNG; DrawMotive decodes the versioned graph envelope from the text representation to retain editable objects, labels and connections. Both formats come from one native capture of the selected graph, not a whole-document screenshot. Large selection images are proportionally reduced to fit the native raster budget; graph data retains the full geometry. `copySelection(token, { png: true })` also exposes that PNG companion as bytes for custom hosts. Only the system clipboard text envelope encodes the graph bytes as base64, because other applications exchange it as text. Internal-only copies skip raster rendering. The older `writeText` fallback carries graph data alone.

## State and events

### State and subscriptions

| Member | Contract |
| --- | --- |
| `lifecycle` | Read-only `ready`, `disposing`, `disposed` |
| `getState()` | Promise of current `EditorState` |
| `onStateChanged(listener)` | Immediate replay of known state, then changes |
| `onPreferencesChanged(listener)` | Replays a known value if available, then successful runtime changes |
| `onDisposed(listener)` | Called once at closure; immediately if already disposed |
| `onEvent(name, listener)` | Event subscription; no immediate replay |

Each subscription returns an unsubscribe function. Event callbacks are synchronous notifications; catch failures from asynchronous work you start inside them.

`EditorState` includes `revision: string | null`, `health: 'healthy' | 'faulted'`, `editingEnabled`, `busy`, `canUndo`, `canRedo`, and optional `tool`, `zoom`, `sketchyMode`, and `prompt`. The optional `prompt: string | null` is the current native creation instruction; it is absent or null outside creation. A busy drawing gesture can still have a prompt. Use these values to enable controls; the engine remains authoritative when a command arrives. Selection/zoom/pan do not advance the document revision.

Public `onEvent` names are:

| Name | Payload / initialization |
| --- | --- |
| `disposing` | Synchronous notification when disposal starts, before pending native cleanup; no payload |
| `selectionChanged` | `EditorSelectionSnapshot`; use `getSelection()` for the initial value |
| `textEditingRequested` | `EditorTextEditIntent`; external text-input intent |
| `fontCacheStatus` | `{ path, cache, detail? }`; use `getFontCacheStatus()` for startup results |

For an initial read alongside a subscription, do not let an older read overwrite a newer event. The pattern below tracks notifications while the initial request is pending:

```javascript
let notifications = 0;
const stop = editor.onEvent('selectionChanged', value => {
  notifications++;
  renderSelection(value); // Host UI.
});
const initial = await editor.getSelection();
if (notifications === 0) renderSelection(initial);
```

## Preferences, fonts and Workers

### Preferences and themes

`await editor.getPreferences()` returns `{ darkTheme?, showGrid?, snapToGrid? }`. `await editor.setPreferences(partial)` accepts those boolean fields and persists the successful update through host-side localStorage. Unknown fields are rejected. `onPreferencesChanged` reflects authoritative successful updates; use an initial `getPreferences()` when no value has been observed.

Preferences are origin-wide editor preferences, not per-account or document data. Each live runtime has its own applied state; do not assume automatic cross-tab propagation. `colorScheme` on React UI controls the chrome's light/dark appearance; set `darkTheme` through the instance when changing the canvas theme too. Sketchy mode is document state and uses `setSketchyMode`, not preferences.

### Font cache

A separate Dedicated Worker stores fonts in OPFS. Stable resource paths own filenames; hashes are validation metadata. A manifest hash change downloads and overwrites the same file, including truncating shorter replacements. Font parsing/layout remain in C#, while browser font faces support inline DOM text.

`editor.getFontCacheStatus()` synchronously returns read-only status summaries, including startup fonts. Subscribe to `fontCacheStatus` for later results:

| `cache` | Meaning |
| --- | --- |
| `hit` | Cached bytes match manifest hash and size |
| `stored` | Verified downloaded bytes were saved |
| `unavailable` | OPFS unavailable; verified online bytes are usable without persistent caching |
| `write-failed` | Cache write failed; verified online bytes are usable without persistent caching |

There is no CacheStorage or IndexedDB font-cache fallback. Missing offline fonts and invalid downloaded bytes fail resource preparation; cache failures do not justify rendering with unverified bytes. Font OPFS alone does not provide complete App/WASM offline startup.

### Worker relocation

All document IndexedDB operations run in the SDK's static Dexie Worker. Font I/O uses a separate OPFS Worker. Do not open their database or reproduce transactions in application code. Persistent mode requires IndexedDB, Workers and origin-wide Web Locks. Browser storage can be denied or evicted; external backups remain the host's responsibility.

Standalone persistence does not require a synchronization module. Local edits,
Undo/Redo and reopening retain bounded active history and clocks without generating
outgoing delivery records. Checkpoint state and its engine-supplied clock metadata
are committed atomically. Private application composition may register delivery;
its offline outbox is distinct from standalone local history and is not a public
editor API.

Each account namespace and document has its own IndexedDB database. Its name
encodes the complete identity rather than a hash, and rows do not repeat the
account/document key. A normal edit appends the original immutable transaction
bytes, small replica metadata, and a receipt; it does not rewrite the scene or
previous history. Native owns one opaque checkpoint containing the newest loading
scene, an older normalized undo anchor, and the bounded history between them. The
SDK atomically replaces that one blob; it does not rotate or nest opaque snapshots.
The private storage boundary returns the blob with the retained journal
suffix after its explicit `snapshotAfterJournalId` cut. A snapshot can precede
later journal entries committed in the same batch; those entries still replay.

The immutable original journal after the adopted published checkpoint remains
available through the private atomic `storage.journal` boundary for recovery
after a server reset, including records already acknowledged by transport. Reserved
`$origin:<32 lower hex guid>` records archive original scene bytes in journal order.
They are excluded from checkpoint replay suffixes and rejected from the outbox;
they do not add another active undo snapshot. Private replication reads a stable
`snapshotKey` from the durable cut so ordinary appends need not export a full scene.
The private replication adapter passes the server clock to native, which proves the
missing suffix is complete and returns original transaction bytes in causal order.
The SDK decodes and copies that ordered suffix; it does not infer order from the
raw storage archive or send archival origin records to transport.

An empty checkpoint payload retains the previous snapshot. Omitted replica
metadata retains the previous metadata on an append, and clears it when a
nonempty snapshot replaces the scene. Nonempty writes require an explicit journal
cut (null means before the entire log); unknown or regressing cuts reject atomically.
Receipts use SHA-256 over every normalized logical request field and length-framed
bytes, independent of the current scene. This is cryptographic byte identity, not
retention of historical snapshot payloads: retired blobs and replica-state bytes
are not kept in receipts. Matching retries also verify the original immutable
journal and outbox bytes. Missing evidence fails unless native has atomically
adopted a full published checkpoint that certifies its retirement; changed
retained evidence always fails. Web Crypto SHA-256 is required; there is no weaker identity fallback.
Outbox acknowledgements
remove pending membership while retaining immutable identity evidence, so neither
an identical retry nor a later edit can resurrect an acknowledged record.

Private native reconciliation binds storage to the document generation and
published revision. Its full checkpoint and explicit journal/outbox retirement
commit together, after any uncertain earlier commit has resolved. Ordinary
retirement cannot pass the adopted published clock; explicit native branch
abandonment can retire an incompatible suffix and install a fresh writer. A
transport ACK alone never authorizes original-journal deletion. Exact receipt
retries do not recreate rows or pending membership removed by that adoption.

Persistent storage uses the fixed `document-v4` database generation. Previous
shared and per-document formats are ignored: the SDK never opens or imports them,
and does not remove their database files. Only data written in the current
generation is restored. Reopening retains that data; explicit document deletion
clears its snapshot, journal, metadata, receipts and pending delivery records
atomically, without importing anything on the next open.

Hosts configure only an opaque namespace and document ID. A session holds one
writer lease for that identity. There is no previous-identity or migration option;
changing identity starts independent storage. Current-format retries use exact
cryptographic batch identity and immutable transaction evidence, including after
acknowledgement or snapshot replacement.

The two build artifacts are `dist/workers/document.worker.js` and `dist/workers/resource.worker.js`. Both are self-contained classic Worker scripts. If the bundler/host does not preserve their module-relative URLs, copy these exact files from the same package version into your static asset pipeline and provide their served locations:

```javascript
const editor = await createEditor({
  container,
  assetBaseUrl: '/editor/',
  persistence: { mode: 'persistent', namespace: 'local-diagrams', documentId: 'diagram-1' },
  workerUrls: {
    document: '/editor-workers/document.worker.js',
    resource: '/editor-workers/resource.worker.js',
  },
});
```

For a host needing a custom loader, `workerFactory` receives a URL and optional `{ name }`. Return the Worker and an idempotent disposer that terminates it and releases any Blob URL you created. Do not import internal SDK factory files. The SDK owns when to invoke the disposer. Keep Worker loading and `worker-src`/`connect-src`/WASM CSP permissions consistent with the host's actual asset origins. VS Code's final host migration is still pending; these hooks are not a claim that the migrated integration is complete.

## Errors and lifecycle

Public methods validate basic shapes in JS and semantic constraints in C#. Invalid local options reject with TypeError. Native and Worker failures carry code, message and optional cause. Error codes are extensible strings.

| Code / condition | Host response |
| --- | --- |
| `EditorAlreadyMounted`, `StartupTimeout` | Verify matching runtime/package, asset URLs, CSP and startup diagnostics |
| `EditorBusy`, `InteractionBusy` | Finish the current gesture/text operation; do not silently cancel it |
| `EditingDisabled`, `UnsupportedCommand`, `EmptySelection` | Update controls from current permissions/capabilities/selection |
| `StaleSelection`, `InvalidTarget` | Refresh the relevant UI or reopen the intended document; reject stale intent |
| `InvalidArgument`, `InvalidDocument`, `MissingDocument` | Report invalid input; preserve the current document |
| `StorageConflict` | Resolve the existing writer or changed checkpoint; do not add another writer |
| `StorageUnavailable`, `StorageWorkerFailed` | Report persistence failure; do not silently downgrade an existing persistent document |
| `EditorFaulted` | Stop edits/exports; explicitly recover the pending storage batch or load a known-good document |
| `NoPendingCommit` | No retained batch exists for `retryPersistence`; it is not a generic retry button |
| `PreferenceReadFailed`, `PreferenceWriteFailed`, `InvalidPreferences` | Report preference storage failure |
| `ResourceUnavailable`, `ResourceHashMismatch`, `ResourceWorkerFailed` | Restore valid matching resources/connectivity; do not use corrupt cache bytes |
| `ClipboardEmpty`, `ClipboardUnavailable`, `ClipboardPermissionDenied`, `ClipboardFormatUnsupported` | Ask for a supported source/access or use an explicit internal operation |
| `UnsupportedImageFormat` | Neither native nor browser decoding supports the source; provide another encoded image format |
| `SelectionTooLarge` | Reduce selection content to fit the 1 MiB reference-transaction limit; document, history and selection remain unchanged and the editor remains usable |
| `EditorDisposed` | Stop using this instance |
| `DisposeCleanupUnconfirmed` | Cleanup was not confirmed; reload the page before opening a successor |

A local transaction failure may set health to faulted and revision to null. retryPersistence is reserved for an identical retained storage batch with uncertain completion. Direct editor operations have no transport timeout or automatic retry.

Await editor.dispose() before switching documents. It waits for document operations, disposes the native root and document scope, releases Workers/writer ownership and removes the native canvas. Persistent documents remain; the internal copy buffer is discarded. Blazor and browser fonts stay loaded for the page. Only one active canvas is supported. Unconfirmed cleanup blocks a successor until page reload.

## How JS interoperates with the engine

**The public API uses named asynchronous functions. Internally, JS calls a single managed semantic dispatcher directly.**

The SDK serializes native operations, invokes ExecuteAsync(method, arguments) on the current .NET object reference and resolves the returned Promise. C# validates intent, applies transactions and publishes immutable state/selection events. There is no frame, window-message handshake or runtime MessagePort.

Storage, font and preference callbacks are direct JS functions independent of the operation queue, so C# can await them without deadlock. Dedicated Workers own IndexedDB and OPFS I/O using request IDs. Subscription registration and clipboard helpers remain in JS. Private synchronization is owned by the site.

Use `editor.setTool('rectangle')`, `editor.editScene({ revision, description, changes })` and the other documented functions. There is no supported `editor.sendCommand(...)`, raw-port accessor or direct call to internal Blazor globals. Do not deep-import protocol/Worker implementation files. Host controls use the same semantic batch API. Private synchronization integration remains separate site work and is not documented as a public SDK facility.

## Integration checklist

- Use one matching SDK/runtime/Worker set and explicitly size the container.
- Mount one public canvas and let the host own web controls.
- Configure native text policy independently of host toolbars.
- Choose a temporary document or an explicit persistent identity; await disposal before switching.
- Read capabilities/state and retain the selection token for the user's displayed intent.
- Keep model and canvas screen coordinates distinct, both Y down.
- Save opaque snapshots with their revision and keep older acknowledgments from clearing newer edits.
- Start OS clipboard access in a user gesture and expose internal copy/paste explicitly.
- Handle resource/storage failures, uncertain request completion and cleanup errors.
- Verify the actual packaged native WASM/canvas in the target browser. Draft component/Worker checks do not replace standalone-editor or real-App E2E.
