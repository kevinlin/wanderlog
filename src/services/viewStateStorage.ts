// localStorage-only view state (device-local preferences, not synced)

const LAST_VIEWED_BASE_PREFIX = 'wanderlog_last_viewed_base_';
const MAP_LAYER_PREFERENCES_KEY = 'wanderlog_map_layer_preferences';
const CURRENT_TRIP_ID_KEY = 'wanderlog_current_trip_id';
const JOURNAL_MAP_SHARE_KEY = 'wanderlog_journal_map_share';

export const JOURNAL_MAP_SHARE = { default: 40, max: 60, min: 25 } as const;

export const getCurrentTripId = (): string | null => {
  try {
    return localStorage.getItem(CURRENT_TRIP_ID_KEY);
  } catch (error) {
    console.warn('Failed to load current trip id from localStorage:', error);
    return null;
  }
};

export const setCurrentTripId = (tripId: string | null): void => {
  try {
    if (tripId === null) {
      localStorage.removeItem(CURRENT_TRIP_ID_KEY);
    } else {
      localStorage.setItem(CURRENT_TRIP_ID_KEY, tripId);
    }
  } catch (error) {
    console.warn('Failed to save current trip id to localStorage:', error);
  }
};

export const getLastViewedBase = (tripId: string): string | null => {
  try {
    return localStorage.getItem(`${LAST_VIEWED_BASE_PREFIX}${tripId}`);
  } catch (error) {
    console.warn('Failed to load last viewed base from localStorage:', error);
    return null;
  }
};

export const setLastViewedBase = (tripId: string, baseId: string): void => {
  try {
    localStorage.setItem(`${LAST_VIEWED_BASE_PREFIX}${tripId}`, baseId);
  } catch (error) {
    console.warn('Failed to save last viewed base to localStorage:', error);
  }
};

export const getJournalMapShare = (): number => {
  try {
    const stored = localStorage.getItem(JOURNAL_MAP_SHARE_KEY);
    if (stored === null) return JOURNAL_MAP_SHARE.default;
    const share = Number(stored);
    if (!(Number.isFinite(share) && share >= JOURNAL_MAP_SHARE.min && share <= JOURNAL_MAP_SHARE.max)) {
      return JOURNAL_MAP_SHARE.default;
    }
    return share;
  } catch (error) {
    console.warn('Failed to load journal map share from localStorage:', error);
    return JOURNAL_MAP_SHARE.default;
  }
};

export const setJournalMapShare = (share: number): void => {
  try {
    localStorage.setItem(JOURNAL_MAP_SHARE_KEY, String(share));
  } catch (error) {
    console.warn('Failed to save journal map share to localStorage:', error);
  }
};

export type MapTypeId = 'roadmap' | 'satellite' | 'terrain' | 'hybrid';

export interface OverlayLayers {
  bicycling: boolean;
  traffic: boolean;
  transit: boolean;
}

export interface MapLayerPreferences {
  mapType: MapTypeId;
  overlayLayers: OverlayLayers;
}

const DEFAULT_MAP_LAYER_PREFERENCES: MapLayerPreferences = {
  mapType: 'roadmap',
  overlayLayers: {
    traffic: false,
    transit: false,
    bicycling: false,
  },
};

const isValidMapType = (mapType: unknown): mapType is MapTypeId =>
  typeof mapType === 'string' && ['roadmap', 'satellite', 'terrain', 'hybrid'].includes(mapType);

const isValidOverlayLayers = (overlayLayers: unknown): overlayLayers is OverlayLayers => {
  if (typeof overlayLayers !== 'object' || overlayLayers === null) {
    return false;
  }
  const obj = overlayLayers as Record<string, unknown>;
  return typeof obj.traffic === 'boolean' && typeof obj.transit === 'boolean' && typeof obj.bicycling === 'boolean';
};

export const getMapLayerPreferences = (): MapLayerPreferences => {
  try {
    const stored = localStorage.getItem(MAP_LAYER_PREFERENCES_KEY);
    if (!stored) {
      return DEFAULT_MAP_LAYER_PREFERENCES;
    }

    const parsed = JSON.parse(stored);
    if (!(isValidMapType(parsed.mapType) && isValidOverlayLayers(parsed.overlayLayers))) {
      console.warn('Invalid map layer preferences in localStorage, using defaults');
      return DEFAULT_MAP_LAYER_PREFERENCES;
    }

    return parsed;
  } catch (error) {
    console.warn('Failed to load map layer preferences from localStorage:', error);
    return DEFAULT_MAP_LAYER_PREFERENCES;
  }
};

export const setMapLayerPreferences = (preferences: MapLayerPreferences): void => {
  try {
    localStorage.setItem(MAP_LAYER_PREFERENCES_KEY, JSON.stringify(preferences));
  } catch (error) {
    console.warn('Failed to save map layer preferences to localStorage:', error);
  }
};

export const saveMapType = (mapType: MapTypeId): void => {
  const preferences = getMapLayerPreferences();
  preferences.mapType = mapType;
  setMapLayerPreferences(preferences);
};

export const saveOverlayLayers = (overlayLayers: OverlayLayers): void => {
  const preferences = getMapLayerPreferences();
  preferences.overlayLayers = overlayLayers;
  setMapLayerPreferences(preferences);
};
