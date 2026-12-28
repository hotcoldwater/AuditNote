export type Preference = 'highlight' | 'levels';

export function readPreference(key: Preference) {
  try {
    return window.localStorage.getItem('auditnote.ui.' + key) !== 'off';
  } catch {
    return true;
  }
}

export function savePreference(key: Preference, enabled: boolean) {
  try {
    window.localStorage.setItem('auditnote.ui.' + key, enabled ? 'on' : 'off');
    return true;
  } catch {
    return false;
  }
}
