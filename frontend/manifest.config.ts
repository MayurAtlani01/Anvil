import { defineManifest } from '@crxjs/vite-plugin';

const manifest = defineManifest({
  manifest_version: 3,
  name: 'Anvil — Learning Assistant',
  version: '0.1.0',
  description: 'AI-powered learning assistant inside your browser for Reading, Interview Prep, and Exam Revision.',
  action: {
    default_popup: 'src/popup/index.html',
    default_icon: {
      '16': 'icons/16.png',
      '32': 'icons/32.png',
      '48': 'icons/48.png',
      '128': 'icons/128.png',
    },
  },
  side_panel: {
    default_path: 'src/sidepanel/index.html',
  },
  background: {
    service_worker: 'src/background/index.ts',
    type: 'module',
  },
  content_scripts: [
    {
      matches: ['http://*/*', 'https://*/*'],
      // The Studio is ANVIL itself; the page tools would cover its buttons.
      exclude_matches: ['https://anvil-nine-taupe.vercel.app/studio*', 'http://localhost:3000/studio*'],
      js: ['src/content/index.tsx'],
      run_at: 'document_start',
    },
  ],
  permissions: [
    'storage',
    'unlimitedStorage',
    'activeTab',
    'scripting',
    'sidePanel',
    'contextMenus',
    'tabs',
    'alarms',
    'identity',
  ],
  externally_connectable: {
    matches: [
      'https://anvil-nine-taupe.vercel.app/*',
      'http://localhost:3000/*',
      'http://127.0.0.1:3000/*',
    ],
  },
  host_permissions: ['http://*/*', 'https://*/*'],
  icons: {
    '16': 'icons/16.png',
    '32': 'icons/32.png',
    '48': 'icons/48.png',
    '128': 'icons/128.png',
  },
});

export default manifest;

