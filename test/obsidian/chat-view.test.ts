// ChatView (src/ui/ChatView.ts) visibility: a desktop window that lost focus counts as not visible (polling
// drops to background), window blur and focus re-evaluate it, and mobile ignores document focus.
import { signal } from '@preact/signals';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, Platform, WorkspaceLeaf } from 'obsidian';
import { ContextCapture } from '../../src/obsidian/context-capture';
import type ClaudsidianPlugin from '../../src/main';
import { DEFAULT_SETTINGS } from '../../src/settings';
import { ChatView } from '../../src/ui/ChatView';
import { FakeAuth, FakeStore, SIGNED_IN } from '../ui/shell-fakes';

function setup() {
  const app = new App();
  const store = new FakeStore();
  const plugin = {
    app,
    store,
    settings: structuredClone(DEFAULT_SETTINGS),
    capture: new ContextCapture(app, { ownViewType: 'claudsidian-chat' }),
    auth: new FakeAuth(null),
    manifest: { id: 'claudsidian', version: 'test' },
    saveSettings: vi.fn(async () => {}),
    ui: { showNewSession: signal(false) },
    settingsChanged: signal(0),
    register: vi.fn(),
  } as unknown as ClaudsidianPlugin;
  const view = new ChatView(new WorkspaceLeaf(), plugin);
  return { view, store, plugin };
}

describe('ChatView visibility', () => {
  let hasFocus: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    Platform.isMobile = false;
  });
  afterEach(() => {
    hasFocus.mockRestore();
    Platform.isMobile = false;
  });

  it('treats a blurred desktop window as not visible', () => {
    const { view } = setup();
    expect(view.isViewVisible()).toBe(true);
    hasFocus.mockReturnValue(false);
    expect(view.isViewVisible()).toBe(false);
  });

  it('ignores document focus on mobile', () => {
    Platform.isMobile = true;
    const { view } = setup();
    hasFocus.mockReturnValue(false);
    expect(view.isViewVisible()).toBe(true);
  });

  it('mirrors window blur and focus into the store while open, and stops after close', async () => {
    const { view, store } = setup();
    await view.onOpen();
    expect(store.visible.value).toBe(true);

    hasFocus.mockReturnValue(false);
    window.dispatchEvent(new Event('blur'));
    expect(store.visible.value).toBe(false);

    hasFocus.mockReturnValue(true);
    window.dispatchEvent(new Event('focus'));
    expect(store.visible.value).toBe(true);

    await view.onClose();
    view.unload();
    expect(store.visible.value).toBe(false);
    hasFocus.mockReturnValue(true);
    window.dispatchEvent(new Event('focus'));
    expect(store.visible.value).toBe(false);
  });

  it('does not listen for window focus on mobile', async () => {
    Platform.isMobile = true;
    const { view, store } = setup();
    const add = vi.spyOn(window, 'addEventListener');
    await view.onOpen();
    expect(add.mock.calls.map((c) => c[0])).not.toContain('blur');
    hasFocus.mockReturnValue(false);
    window.dispatchEvent(new Event('blur'));
    expect(store.visible.value).toBe(true);
    add.mockRestore();
    await view.onClose();
    view.unload();
  });
});

describe('ChatView startup', () => {
  it('onOpen resolves without waiting for the last-session restore (it would hold layoutReady)', async () => {
    const { view, store, plugin } = setup();
    plugin.settings.lastSessionId = 'cse_last';
    (plugin as unknown as { auth: FakeAuth }).auth = new FakeAuth(SIGNED_IN);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const refresh = vi.spyOn(store, 'refreshSessions').mockImplementation(() => gate);
    let opened = false;
    void view.onOpen().then(() => (opened = true));
    await Promise.resolve();
    await Promise.resolve();
    expect(refresh).toHaveBeenCalled();
    expect(opened).toBe(true);
    release();
    await view.onClose();
    view.unload();
  });
});
