import type { SyncConfig, SyncRunRecord } from '../types/sync';
import { DEFAULT_CONFIG } from './defaults';

const CONFIG_KEY = 'syncdeck_config_v1';
const HISTORY_KEY = 'syncdeck_history_v1';
const THEME_KEY = 'syncdeck_theme_v1';

export function loadConfig(): SyncConfig {
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    if (!raw) return DEFAULT_CONFIG;
    const parsed = JSON.parse(raw) as Partial<SyncConfig>;
    if (!parsed || !Array.isArray(parsed.sources) || !Array.isArray(parsed.destinations)) {
      return DEFAULT_CONFIG;
    }
    return {
      sources: parsed.sources,
      destinations: parsed.destinations,
      excludes: Array.isArray(parsed.excludes) ? parsed.excludes : DEFAULT_CONFIG.excludes,
      options: {
        ...DEFAULT_CONFIG.options,
        ...(parsed.options || {}),
      },
    };
  } catch {
    return DEFAULT_CONFIG;
  }
}

export function saveConfig(config: SyncConfig): void {
  try {
    localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadHistory(): SyncRunRecord[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SyncRunRecord[]).slice(0, 100) : [];
  } catch {
    return [];
  }
}

export function saveHistory(records: SyncRunRecord[]): void {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(records.slice(0, 100)));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadTheme(): 'light' | 'dark' {
  try {
    const raw = localStorage.getItem(THEME_KEY);
    if (raw === 'dark' || raw === 'light') return raw;
    return 'light';
  } catch {
    return 'light';
  }
}

export function saveTheme(theme: 'light' | 'dark'): void {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Ignore
  }
}
