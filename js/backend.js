/* ═══════════════════════════════════════════
   BACKEND — chooses where data lives for this tab
   Vertex KANBAN System

   cloud: Firebase Auth + Firestore (real project, or the local
          Emulator Suite with ?emulator=1)
   local: this browser's storage (demo, offline, or when Firebase
          is not configured yet)
   ═══════════════════════════════════════════ */

const Backend = (() => {
  const MODE_KEY = 'vertex_mode';
  const EMULATOR_KEY = 'vertex_emulator';
  const EMULATOR_CONFIG = { apiKey: 'demo-api-key', authDomain: 'demo-vertex.firebaseapp.com', projectId: 'demo-vertex', appId: 'demo-app' };
  let active = 'local';
  let fallbackReason = '';

  function settingsObject() { return window.VERTEX_FIREBASE || {}; }

  function usesEmulator() {
    const params = new URLSearchParams(location.search);
    if (params.has('emulator')) sessionStorage.setItem(EMULATOR_KEY, params.get('emulator') === '0' ? '0' : '1');
    const flag = sessionStorage.getItem(EMULATOR_KEY);
    return flag === '1' || (flag !== '0' && !!settingsObject().useEmulator);
  }

  /** True once firebase-config.js holds real values instead of the placeholders. */
  function configured() {
    const c = settingsObject().config || {};
    const filled = v => typeof v === 'string' && v.length > 8 && !/BURAYA|YOUR_|XXXX|PLACEHOLDER/i.test(v);
    return filled(c.apiKey) && filled(c.appId) && !!c.projectId;
  }

  function cloudAvailable() { return usesEmulator() || configured(); }

  /** Mode this tab should start in. */
  function preferredMode() {
    if (sessionStorage.getItem(MODE_KEY) === 'local') return 'local';
    return cloudAvailable() ? 'cloud' : 'local';
  }

  function firebaseSettings() {
    const emulator = usesEmulator();
    return {
      emulator,
      config: emulator ? EMULATOR_CONFIG : settingsObject().config,
      // The emulator accepts every request, and reCAPTCHA would not vouch for a demo project.
      appCheck: emulator ? null : settingsObject().appCheck || null
    };
  }

  function setActive(mode, reason = '') { active = mode; fallbackReason = reason; }
  function isCloud() { return active === 'cloud'; }

  /** Run this tab on local storage (used by the demo while the cloud is configured). */
  function useLocalInThisTab() { sessionStorage.setItem(MODE_KEY, 'local'); }
  function useCloudInThisTab() { sessionStorage.removeItem(MODE_KEY); }

  return {
    preferredMode, firebaseSettings, setActive, isCloud, cloudAvailable, usesEmulator, configured,
    useLocalInThisTab, useCloudInThisTab,
    get active() { return active; },
    get fallbackReason() { return fallbackReason; }
  };
})();
