import type { AppletSourceFile } from '../../types/applet';
import { CINNAMON_AND_DOCS_FILES } from './cinnamonAndDocsFiles';
import { CORE_SOURCE_FILES } from './coreFiles';
import { UI_AND_PLUGIN_SOURCE_FILES } from './uiAndPluginFiles';

/**
 * Unified sorted catalog of all source files packaged into the installable
 * Linux Mint >= 22.3 Nextcloud Deck Kanban applet archive.
 */
export const ALL_APPLET_SOURCE_FILES: AppletSourceFile[] = [
  ...CINNAMON_AND_DOCS_FILES.filter((f) => f.category === 'cinnamon'),
  ...CORE_SOURCE_FILES,
  ...UI_AND_PLUGIN_SOURCE_FILES,
  ...CINNAMON_AND_DOCS_FILES.filter((f) => f.category === 'i18n'),
  ...CINNAMON_AND_DOCS_FILES.filter((f) => f.category === 'packaging'),
];
