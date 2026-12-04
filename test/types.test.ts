import { createEditor, EditorError, type EditorSnapshot, type EditorState, type EditorLicenseStatus } from '@drawmotive/editor';
import { createEditor as browserEditor } from '@drawmotive/editor/browser';

async function mount(container: HTMLElement) {
  const editor = await createEditor({ container, assetBaseUrl: '/editor/', textEditing: 'inline', licenseKey: 'deployment-key' });
  const license: EditorLicenseStatus = await editor.getLicenseStatus();
  const licenseState: 'free' | 'licensed' = license.state;
  const expiry: string | undefined = license.expiresAt;
  // @ts-expect-error License status is an immutable native snapshot.
  license.state = 'licensed';
  void licenseState; void expiry;
  const state: EditorState = await editor.getState();
  const unsubscribe = editor.onStateChanged(next => { void next.revision; });
  const result: EditorSnapshot = await editor.exportSnapshot({ formats: ['raw', 'png', 'svg'], render: { scale: 2 } });
  await editor.replaceDocument(result.raw!);
  await editor.replacePngDocument(result.png!.bytes);
  const imageSelection = await editor.pasteImage(result.png!.bytes, { x: 120, y: 80 });
  void imageSelection.token;
  const selection = await editor.getSelection();
  const node = selection.items[0];
  const hasNodeImage: boolean | undefined = node.resolved.nodeImage;
  const updatedSelection = await editor.setNodeImage(selection.token, selection.revision, node.id, hasNodeImage ? null : result.png!.bytes);
  void updatedSelection.anchor;
  // @ts-expect-error Node images accept bytes or null.
  await editor.setNodeImage(selection.token, selection.revision, node.id, new Blob());
  // @ts-expect-error Raster input is encoded file bytes, not a Blob.
  await editor.pasteImage(new Blob(), { x: 120, y: 80 });
  // @ts-expect-error Binary documents are bytes, not base64 text.
  await editor.replaceDocument('AQID');
  await editor.replaceTextGraph('B -> C');
  const scene = await editor.getScene();
  await editor.editScene({revision:scene.revision,description:'Update document',changes:[{path:['title'],value:'Example'},
    ...scene.items.map(item => ({itemId:item.id,path:['xData','custom:label'],value:'Host annotation'}))]});
  // @ts-expect-error Property-specific commands are not part of the SDK.
  editor.setProperty({}, {});
  await editor.fitViewport({ padding: 60 });
  await editor.setEditingEnabled(false);
  // @ts-expect-error Host web actions belong to private UI.
  await editor.setActionState('host.save', { enabled: false });
  // @ts-expect-error Chrome configuration is not a canvas API.
  void editor.ui;
  await editor.clearDocument();
  await editor.undo();
  await editor.redo();
  unsubscribe();
  await editor.dispose();
  void state;
}
void mount;
void browserEditor;
void EditorError;
// @ts-expect-error A mount container is required.
createEditor({});
// @ts-expect-error Unknown buttons are not public capabilities.
createEditor({ container: document.body, ui: { buttons: { save: true } } });
// @ts-expect-error Product identity is not an editor option.
createEditor({ container: document.body, product: 'vscode' });
// @ts-expect-error Persistent storage accepts no previous document identity.
createEditor({ container: document.body, persistence: { mode: 'persistent', namespace: 'account', documentId: 'opaque:document', legacyDocumentId: 'previous' } });
