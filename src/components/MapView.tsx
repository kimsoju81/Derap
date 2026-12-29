import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  MapContainer,
  Marker,
  Polyline,
  Popup,
  TileLayer,
  useMap,
  useMapEvents,
} from 'react-leaflet';
import * as L from 'leaflet';
import { maplibreGL } from '@maplibre/maplibre-gl-leaflet';
import { setWorkerUrl } from 'maplibre-gl';
import workerScriptRaw from 'maplibre-gl/dist/maplibre-gl-worker.mjs?raw';
import { maptilerLayer, MapStyle } from '@maptiler/leaflet-maptilersdk';
import 'leaflet/dist/leaflet.css';
import 'maplibre-gl/dist/maplibre-gl.css';
import {
  DerapSettings,
  GpsPosition,
  LocalReport,
  MapPickMode,
  NavMapViewMode,
  Place,
  RouteData,
  RouteWeatherWarning,
  SearchAlongRouteCategoryId,
  SearchAlongRoutePoi,
} from '../types/navigation';
import {
  calculateBearing,
  getDistanceMeters,
  snapCoordinateToRoute,
} from '../services/routing';
import {
  MAP_DATA_VERSION,
  getActiveMapDataVersion,
} from '../services/geocoding';
import { Speedometer } from './Speedometer';
import { Smooth3DVehicleMarker } from './Vehicle3DMarker';
import { createMapPoiMarkerIcon } from '../utils/poiIcons';

export interface MapPoiPin {
  categoryId: string;
  place: Place;
}

// Sediakan MapLibre Web Worker menggunakan Blob URL dalam memori supaya tidak gagal dimuatkan di persekitaran Vite / Cloud Run
if (typeof window !== 'undefined' && typeof Blob !== 'undefined' && typeof URL !== 'undefined') {
  try {
    const cleanWorkerCode = workerScriptRaw.replace(
      /export\s*\{[^}]*\}\s*;?\s*(\/\/#.*)?$/s,
      ''
    );
    const workerBlob = new Blob([cleanWorkerCode], {
      type: 'application/javascript',
    });
    const workerBlobUrl = URL.createObjectURL(workerBlob);
    setWorkerUrl(workerBlobUrl);
  } catch {
    // Abaikan jika persekitaran tidak menyokong Blob URL
  }
}

// Pautan rasmi gaya jubin peta OpenFreeMap (Rujukan: https://tiles.openfreemap.org/styles/positron, liberty, fiord, bright)
export const OPENFREEMAP_STYLE_URLS: Record<
  'positron' | 'ofm-fiord' | 'ofm-3d' | 'ofm-bright',
  string
> = {
  positron: 'https://tiles.openfreemap.org/styles/positron',
  'ofm-fiord': 'https://tiles.openfreemap.org/styles/fiord',
  'ofm-3d': 'https://tiles.openfreemap.org/styles/liberty',
  'ofm-bright': 'https://tiles.openfreemap.org/styles/bright',
};

function getOfflineFallbackTileDataUrl(z: number, isNight = false): string {
  const bg = isNight ? '#0f172a' : '#f1f5f9';
  const grid = isNight ? '#1e293b' : '#cbd5e1';
  const text = isNight ? '#64748b' : '#94a3b8';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="${bg}"/><path d="M0 64h256M0 128h256M0 192h256M64 0v256M128 0v256M192 0v256" stroke="${grid}" stroke-width="1"/><text x="128" y="132" font-family="Arial,sans-serif" font-size="11" font-weight="bold" fill="${text}" text-anchor="middle">Peta Offline · Z${z}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const DEFAULT_MAPTILER_API_KEY = '4SQFhZOPcg2L52xp1wLu';

type RoadShieldCachedStyle = {
  textSize: unknown;
  textHaloColor: unknown;
  textHaloWidth: unknown;
};

const roadShieldTypographyCache = new WeakMap<
  object,
  Map<string, RoadShieldCachedStyle>
>();

function bumpMapLibreTextSize(size: unknown, delta: number): unknown {
  if (typeof size === 'number' && Number.isFinite(size)) {
    return size + delta;
  }
  if (Array.isArray(size) && size.length > 0) {
    const op = size[0];
    if (op === 'interpolate' && size.length >= 5) {
      const next = [...size];
      for (let i = 4; i < next.length; i += 2) {
        if (typeof next[i] === 'number' && Number.isFinite(next[i])) {
          next[i] = next[i] + delta;
        }
      }
      return next;
    }
    if (op === 'step' && size.length >= 3) {
      const next = [...size];
      if (typeof next[2] === 'number' && Number.isFinite(next[2])) {
        next[2] = next[2] + delta;
      }
      for (let i = 4; i < next.length; i += 2) {
        if (typeof next[i] === 'number' && Number.isFinite(next[i])) {
          next[i] = next[i] + delta;
        }
      }
      return next;
    }
    return ['+', size, delta];
  }
  if (
    size &&
    typeof size === 'object' &&
    Array.isArray((size as { stops?: unknown[] }).stops)
  ) {
    const stopsObj = size as { stops: Array<[unknown, unknown]>; [k: string]: unknown };
    return {
      ...stopsObj,
      stops: stopsObj.stops.map(([z, val]) => [
        z,
        typeof val === 'number' && Number.isFinite(val) ? val + delta : val,
      ]),
    };
  }
  return 12 + delta;
}

/**
 * Semasa sedang navigasi, besarkan saiz fon nombor jalan / Route Shield / Highway Badge (+2)
 * dan tambahkan outline/halo hitam (#000000) pada lapisan simbol vektor MapLibre tanpa mengganggu lapisan lain.
 */
function syncRoadShieldTypography(glMap: any, isNavigating: boolean) {
  if (
    !glMap ||
    typeof glMap.getStyle !== 'function' ||
    typeof glMap.getLayer !== 'function'
  ) {
    return;
  }
  try {
    const style = glMap.getStyle();
    const layers: any[] = Array.isArray(style?.layers) ? style.layers : [];
    if (layers.length === 0) return;

    let cache = roadShieldTypographyCache.get(glMap);
    if (!cache) {
      cache = new Map<string, RoadShieldCachedStyle>();
      roadShieldTypographyCache.set(glMap, cache);
    }

    for (const layer of layers) {
      if (!layer || layer.type !== 'symbol' || !layer.id) continue;
      const layerId = String(layer.id);
      const idLower = layerId.toLowerCase();
      const sourceLayer = String(layer['source-layer'] || '').toLowerCase();
      const textFieldStr = JSON.stringify(
        layer.layout?.['text-field'] ?? ''
      ).toLowerCase();
      const iconImageStr = JSON.stringify(
        layer.layout?.['icon-image'] ?? ''
      ).toLowerCase();

      const isRoadShieldLayer =
        /shield|road[-_]?number|highway[-_]?badge/.test(idLower) ||
        ((sourceLayer === 'transportation_name' ||
          /road|highway|motorway|route/.test(idLower)) &&
          (textFieldStr.includes('ref') ||
            /shield|road_|highway|motorway/.test(iconImageStr)));

      if (!isRoadShieldLayer || !glMap.getLayer(layerId)) continue;

      if (!cache.has(layerId)) {
        cache.set(layerId, {
          textSize:
            glMap.getLayoutProperty?.(layerId, 'text-size') ??
            layer.layout?.['text-size'],
          textHaloColor:
            glMap.getPaintProperty?.(layerId, 'text-halo-color') ??
            layer.paint?.['text-halo-color'],
          textHaloWidth:
            glMap.getPaintProperty?.(layerId, 'text-halo-width') ??
            layer.paint?.['text-halo-width'],
        });
      }

      const orig = cache.get(layerId)!;
      if (isNavigating) {
        glMap.setLayoutProperty?.(
          layerId,
          'text-size',
          bumpMapLibreTextSize(orig.textSize, 2)
        );
        glMap.setPaintProperty?.(layerId, 'text-halo-color', '#000000');
        glMap.setPaintProperty?.(layerId, 'text-halo-width', 1.75);
      } else {
        glMap.setLayoutProperty?.(layerId, 'text-size', orig.textSize);
        glMap.setPaintProperty?.(layerId, 'text-halo-color', orig.textHaloColor);
        glMap.setPaintProperty?.(layerId, 'text-halo-width', orig.textHaloWidth);
      }
    }
  } catch {
    // Abaikan jika gaya vektor sedang dimuatkan
  }
}

/**
 * Lapisan Peta Positron daripada MapTiler menggunakan @maptiler/leaflet-maptilersdk
 * tanpa mengganggu garisan laluan, penanda, bottom sheet, atau carian sedia ada.
 */
function MapTilerPositronLayer({
  enabled,
  isOfflineModeActive = false,
  navigating = false,
  is3DMapStageActive = false,
  isAutoLandscape = false,
}: {
  enabled: boolean;
  isOfflineModeActive?: boolean;
  navigating?: boolean;
  is3DMapStageActive?: boolean;
  isAutoLandscape?: boolean;
}) {
  const map = useMap();
  const syncAndResizeRef = useRef<(() => void) | null>(null);
  const mtMapRef = useRef<any>(null);
  const navigatingRef = useRef<boolean>(navigating);
  navigatingRef.current = navigating;

  useEffect(() => {
    if (
      !enabled ||
      isOfflineModeActive ||
      (typeof navigator !== 'undefined' && !navigator.onLine)
    ) {
      return;
    }

    const prevCenter = map.getCenter();
    const prevZoom = map.getZoom();
    map.invalidateSize({ animate: false });
    map.setView(prevCenter, prevZoom, { animate: false });

    // Pastikan map.attributionControl wujud sebelum onAdd() MapTiler dipanggil (kerana MapContainer menggunakan attributionControl={false})
    const leafletMapAny = map as any;
    const hadAttributionControl = Boolean(leafletMapAny.attributionControl);
    if (!hadAttributionControl) {
      leafletMapAny.attributionControl = {
        addAttribution: () => {},
        removeAttribution: () => {},
      };
    }

    const apiKey =
      (
        (import.meta as unknown as { env?: Record<string, string | undefined> })
          .env?.VITE_MAPTILER_API_KEY || ''
      ).trim() || DEFAULT_MAPTILER_API_KEY;

    let mtLayer: ReturnType<typeof maptilerLayer> | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let resizeTimer: number | null = null;
    let postReadyTimer: number | null = null;
    let isUnmounted = false;

    try {
      mtLayer = maptilerLayer({
        apiKey,
        style: MapStyle.VOYAGER.LIGHT,
      });

      // Lindungi semua kaedah dalaman leaflet-maptilersdk daripada ralat null this._map
      // (seperti _update, _throttledUpdate, _transitionEnd, _zoomEnd, _pinchZoom, _animateZoom, _transformGL, _resize)
      // apabila timer throttle atau requestAnimFrame mencetuskan callback selepas layer dibuang/bertukar peta.
      const mtAny = mtLayer as any;
      const isMtAlive = () =>
        !isUnmounted &&
        Boolean(mtAny._map) &&
        Boolean(mtAny._maptilerMap) &&
        Boolean(mtAny._container);

      const origUpdate =
        typeof mtAny._update === 'function' ? mtAny._update.bind(mtAny) : null;
      const origResize =
        typeof mtAny._resize === 'function' ? mtAny._resize.bind(mtAny) : null;
      const origTransformGL =
        typeof mtAny._transformGL === 'function'
          ? mtAny._transformGL.bind(mtAny)
          : null;
      const origPinchZoom =
        typeof mtAny._pinchZoom === 'function'
          ? mtAny._pinchZoom.bind(mtAny)
          : null;
      const origAnimateZoom =
        typeof mtAny._animateZoom === 'function'
          ? mtAny._animateZoom.bind(mtAny)
          : null;
      const origZoomEnd =
        typeof mtAny._zoomEnd === 'function' ? mtAny._zoomEnd.bind(mtAny) : null;

      if (origUpdate) {
        mtAny._update = function safeMtUpdate(...args: unknown[]) {
          if (!isMtAlive()) return;
          return origUpdate(...args);
        };
        const updateInterval =
          typeof mtAny.options?.updateInterval === 'number'
            ? mtAny.options.updateInterval
            : 32;
        mtAny._throttledUpdate = L.Util.throttle(
          mtAny._update,
          updateInterval,
          mtAny
        );
      }
      if (origResize) {
        mtAny._resize = function safeMtResize(...args: unknown[]) {
          if (!isMtAlive()) return;
          return origResize(...args);
        };
      }
      if (origTransformGL) {
        mtAny._transformGL = function safeMtTransformGL(...args: unknown[]) {
          if (!isMtAlive()) return;
          return origTransformGL(...args);
        };
      }
      if (origPinchZoom) {
        mtAny._pinchZoom = function safeMtPinchZoom(...args: unknown[]) {
          if (!isMtAlive()) return;
          return origPinchZoom(...args);
        };
      }
      if (origAnimateZoom) {
        mtAny._animateZoom = function safeMtAnimateZoom(...args: unknown[]) {
          if (!isMtAlive()) return;
          return origAnimateZoom(...args);
        };
      }
      if (origZoomEnd) {
        mtAny._zoomEnd = function safeMtZoomEnd(...args: unknown[]) {
          if (!isMtAlive()) return;
          return origZoomEnd(...args);
        };
      }
      mtAny._transitionEnd = function safeMtTransitionEnd() {
        if (!isMtAlive()) return;
        L.Util.requestAnimFrame(() => {
          if (!isMtAlive()) return;
          try {
            const z = mtAny._map.getZoom();
            const c = mtAny._map.getCenter();
            const o = mtAny._map.latLngToContainerPoint(
              mtAny._map.getBounds().getNorthWest()
            );
            const canvas =
              mtAny._maptilerMap._actualCanvas ||
              mtAny._maptilerMap.getCanvas?.();
            if (canvas) {
              L.DomUtil.setTransform(canvas, o, 1);
            }
            mtAny._maptilerMap.once('moveend', () => {
              if (!isMtAlive()) return;
              mtAny._zoomEnd?.();
            });
            mtAny._maptilerMap.jumpTo({
              center: c,
              zoom: z - 1,
            });
          } catch {
            // Abaikan jika peta dinyahlekap semasa animasi transisi
          }
        }, mtAny);
      };

      const patchMaptilerSdkMapSafety = (sdkMap: any) => {
        if (!sdkMap) return;
        const patchTarget = (target: any) => {
          if (!target || target.__derapSafeLayersPatched) return;
          target.__derapSafeLayersPatched = true;

          const origGetLayersOrder =
            typeof target.getLayersOrder === 'function'
              ? target.getLayersOrder
              : null;
          target.getLayersOrder = function safeGetLayersOrder(this: any): string[] {
            if (
              !this ||
              !this.style ||
              typeof this.style.getLayersOrder !== 'function'
            ) {
              return [];
            }
            try {
              return (
                (origGetLayersOrder
                  ? origGetLayersOrder.call(this)
                  : this.style.getLayersOrder()) || []
              );
            } catch {
              return [];
            }
          };

          const origGetLayer =
            typeof target.getLayer === 'function' ? target.getLayer : null;
          if (origGetLayer) {
            target.getLayer = function safeGetLayer(this: any, id: string) {
              if (!this || !this.style || typeof this.style.getLayer !== 'function') {
                return undefined;
              }
              try {
                return origGetLayer.call(this, id);
              } catch {
                return undefined;
              }
            };
          }

          const origGetStyle =
            typeof target.getStyle === 'function' ? target.getStyle : null;
          if (origGetStyle) {
            target.getStyle = function safeGetStyle(this: any) {
              if (!this || !this.style) {
                return undefined;
              }
              try {
                return origGetStyle.call(this);
              } catch {
                return undefined;
              }
            };
          }

          const origSetStyle =
            typeof target.setStyle === 'function' ? target.setStyle : null;
          if (origSetStyle) {
            target.setStyle = function safeSetStyle(
              this: any,
              styleArg: any,
              optionsArg?: any
            ) {
              // Apabila MapLibre.Map.prototype.remove() memanggil this.setStyle(null),
              // jangan jalankan Ho.prototype.setStyle(null) yang menjadualkan requestIdleCallback(l -> getLayersOrder) pada style yang telah dimusnahkan
              if (styleArg === null || this?._removed) {
                if (this?.spaceboxLoadingState) {
                  this.spaceboxLoadingState.styleLoadedCallbackFired = true;
                  this.spaceboxLoadingState.styleLoadCallbackSet = true;
                }
                if (this?.style && typeof this.style.destroy === 'function') {
                  try {
                    this.style.destroy();
                  } catch {
                    // Abaikan ralat pemusnahan style
                  }
                }
                if (this) {
                  this.style = null;
                }
                return this;
              }
              return origSetStyle.call(this, styleArg, optionsArg);
            };
          }

          for (const methodName of [
            'initSpace',
            'initHalo',
            'setSpaceFromStyle',
            'setHaloFromStyle',
          ]) {
            const origFn =
              typeof target[methodName] === 'function' ? target[methodName] : null;
            if (origFn) {
              target[methodName] = function safeSpaceHaloMethod(
                this: any,
                ...args: any[]
              ) {
                if (!this || !this.style || this._removed) return;
                try {
                  return origFn.apply(this, args);
                } catch {
                  return;
                }
              };
            }
          }
        };

        const proto1 = Object.getPrototypeOf(sdkMap);
        const proto2 = proto1 ? Object.getPrototypeOf(proto1) : null;
        if (proto2) patchTarget(proto2);
        if (proto1) patchTarget(proto1);
        patchTarget(sdkMap);
      };

      const origInitMaptilerSDK =
        typeof mtAny._initMaptilerSDK === 'function'
          ? mtAny._initMaptilerSDK.bind(mtAny)
          : null;
      if (origInitMaptilerSDK) {
        mtAny._initMaptilerSDK = function safeInitMaptilerSDK(...args: unknown[]) {
          const res = origInitMaptilerSDK(...args);
          patchMaptilerSdkMapSafety(mtAny._maptilerMap);
          return res;
        };
      }

      mtLayer.addTo(map);

      const container = (mtLayer as any).getContainer?.() as HTMLElement | undefined;
      const initialSize =
        (typeof mtAny.getSize === 'function' ? mtAny.getSize() : null) ||
        map.getSize();
      if (container) {
        container.style.position = 'absolute';
        container.style.left = '0';
        container.style.top = '0';
        if (initialSize.x > 0 && initialSize.y > 0) {
          container.style.width = `${initialSize.x}px`;
          container.style.height = `${initialSize.y}px`;
        }
        container.style.zIndex = '5';
        container.style.pointerEvents = 'none';
      }

      const mtMap = mtLayer.getMaptilerSDKMap?.();
      patchMaptilerSdkMapSafety(mtMap);
      mtMapRef.current = mtMap || null;
      const handleMtStyleLoad = () => {
        if (!isUnmounted && mtMap) {
          syncRoadShieldTypography(mtMap, navigatingRef.current);
        }
      };
      mtMap?.on?.('style.load', handleMtStyleLoad);

      const syncView = () => {
        if (
          !isMtAlive() ||
          (typeof document !== 'undefined' && document.visibilityState === 'hidden')
        ) {
          return;
        }
        try {
          mtAny._update?.();
        } catch {
          // Abaikan ralat penyelarasan sementara
        }
      };

      const syncAndResize = () => {
        if (
          !isMtAlive() ||
          (typeof document !== 'undefined' && document.visibilityState === 'hidden')
        ) {
          return;
        }
        try {
          const size =
            (typeof mtAny.getSize === 'function' ? mtAny.getSize() : null) ||
            map.getSize();
          if (container && size.x > 0 && size.y > 0) {
            container.style.width = `${size.x}px`;
            container.style.height = `${size.y}px`;
          }
          mtAny._resize?.();
          mtMap?.resize?.();
          mtAny._update?.();
        } catch {
          // Abaikan ralat penyelarasan saiz sementara
        }
      };

      syncAndResizeRef.current = syncAndResize;

      // Nota: @maptiler/leaflet-maptilersdk sudah mendaftarkan 'move: this._throttledUpdate' secara dalaman.
      // Hanya pasang pendengar pada 'moveend' & 'zoomend' supaya tidak menggandakan panggilan jumpTo WebGL setiap bingkai.
      map.on('moveend', syncView);
      map.on('zoomend', syncView);
      map.on('resize', syncAndResize);

      let roTimer: number | null = null;
      if (typeof ResizeObserver !== 'undefined') {
        const mapContainerEl = map.getContainer();
        if (mapContainerEl) {
          resizeObserver = new ResizeObserver(() => {
            if (roTimer !== null) window.clearTimeout(roTimer);
            roTimer = window.setTimeout(() => {
              roTimer = null;
              syncAndResize();
            }, 120);
          });
          resizeObserver.observe(mapContainerEl);
        }
      }

      mtLayer.on?.('ready', () => {
        if (isUnmounted) return;
        syncRoadShieldTypography(mtMap, navigatingRef.current);
        syncAndResize();
        postReadyTimer = window.setTimeout(syncAndResize, 150);
      });

      resizeTimer = window.setTimeout(() => {
        if (isUnmounted) return;
        map.invalidateSize({ animate: false });
        syncAndResize();
      }, 120);

      return () => {
        isUnmounted = true;
        syncAndResizeRef.current = null;
        mtMapRef.current = null;
        const mtMapAny = mtMap as any;
        if (mtMapAny?.spaceboxLoadingState) {
          mtMapAny.spaceboxLoadingState.styleLoadedCallbackFired = true;
          mtMapAny.spaceboxLoadingState.styleLoadCallbackSet = true;
        }
        mtMap?.off?.('style.load', handleMtStyleLoad);
        if (resizeTimer !== null) window.clearTimeout(resizeTimer);
        if (postReadyTimer !== null) window.clearTimeout(postReadyTimer);
        if (roTimer !== null) window.clearTimeout(roTimer);
        resizeObserver?.disconnect();
        map.off('moveend', syncView);
        map.off('zoomend', syncView);
        map.off('resize', syncAndResize);
        if (mtLayer && map.hasLayer(mtLayer)) {
          try {
            map.removeLayer(mtLayer);
          } catch {
            // Abaikan ralat semasa pembersihan layer
          }
        }
        // Bersihkan pautan logo MapTiler yang ditambah secara automatik apabila bertukar ke peta lain
        try {
          const mapEl = map.getContainer();
          mapEl
            ?.querySelectorAll('a[href="https://www.maptiler.com"]')
            .forEach((node) => node.remove());
        } catch {
          // Abaikan
        }
        if (!hadAttributionControl) {
          delete leafletMapAny.attributionControl;
        }
      };
    } catch {
      isUnmounted = true;
      if (!hadAttributionControl) {
        delete leafletMapAny.attributionControl;
      }
      return undefined;
    }
  }, [enabled, isOfflineModeActive, map]);

  useEffect(() => {
    if (!enabled || isOfflineModeActive) return;
    if (mtMapRef.current) {
      syncRoadShieldTypography(mtMapRef.current, navigating);
    }
  }, [enabled, isOfflineModeActive, navigating]);

  useEffect(() => {
    if (!enabled) return;
    const syncStage = () => {
      try {
        map.invalidateSize({ animate: false, pan: false });
      } catch {
        // Abaikan
      }
      syncAndResizeRef.current?.();
    };
    syncStage();
    const t1 = window.setTimeout(syncStage, 120);
    const t2 = window.setTimeout(syncStage, 340);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [enabled, navigating, is3DMapStageActive, isAutoLandscape, map]);

  return null;
}

const OFM_3D_DEFAULT_ZOOM = 18; // Leaflet 18 = MapLibre 17 (rapat & jelas tanpa perlu tekan '+' dua kali)
const OFM_3D_TARGET_PITCH_DEG = 40; // Sudut pitch seimbang (35–45°) supaya bangunan 3D sejajar dengan jalan
const OFM_3D_MIN_PITCH_LEAFLET_ZOOM = 15.5; // Leaflet 15.5 = MapLibre 14.5 (ambang bangunan fill-extrusion)

/**
 * Memastikan lapisan fill-extrusion bangunan 3D sebenar daripada sumber vektor OpenFreeMap
 * (menggunakan render_height dan render_min_height pada zoom >= 14.5) sentiasa wujud & jelas pada gaya Liberty.
 */
function ensureOpenFreeMap3DBuildingsLayer(glMap: any): string | undefined {
  if (!glMap || typeof glMap.getStyle !== 'function') return undefined;
  try {
    const style = glMap.getStyle();
    if (!style || !style.sources) return undefined;

    const sourceIds = Object.keys(style.sources);
    const vectorSourceId =
      sourceIds.find((id) => id === 'openmaptiles') ||
      sourceIds.find((id) => style.sources[id]?.type === 'vector');
    if (!vectorSourceId) return undefined;

    const layers: any[] = Array.isArray(style.layers) ? style.layers : [];
    const firstSymbolLayerId = layers.find(
      (layer) => layer?.type === 'symbol' && layer?.layout?.['text-field']
    )?.id;

    // Jika gaya liberty sudah mempunyai lapisan 'building-3d', pastikan julat zoom >= 14.5 & ketinggian 3D timbul jelas
    if (glMap.getLayer('building-3d')) {
      try {
        glMap.setLayerZoomRange('building-3d', 14.5, 24);
        glMap.setLayoutProperty('building-3d', 'visibility', 'visible');
        glMap.setPaintProperty('building-3d', 'fill-extrusion-opacity', 0.86);
        glMap.setPaintProperty('building-3d', 'fill-extrusion-vertical-gradient', true);
        glMap.setPaintProperty('building-3d', 'fill-extrusion-height', [
          'coalesce',
          ['get', 'render_height'],
          ['get', 'height'],
          12,
        ]);
        glMap.setPaintProperty('building-3d', 'fill-extrusion-base', [
          'coalesce',
          ['get', 'render_min_height'],
          ['get', 'min_height'],
          0,
        ]);
      } catch {
        // Fallback tambah lapisan tersuai di bawah
      }
      return 'building-3d';
    }

    if (!glMap.getLayer('derap-ofm-3d-buildings')) {
      glMap.addLayer(
        {
          id: 'derap-ofm-3d-buildings',
          type: 'fill-extrusion',
          source: vectorSourceId,
          'source-layer': 'building',
          minzoom: 14.5,
          paint: {
            'fill-extrusion-color': [
              'interpolate',
              ['linear'],
              ['coalesce', ['get', 'render_height'], ['get', 'height'], 12],
              0,
              '#e5e7eb',
              25,
              '#cbd5e1',
              60,
              '#94a3b8',
              120,
              '#64748b',
            ],
            'fill-extrusion-height': [
              'coalesce',
              ['get', 'render_height'],
              ['get', 'height'],
              12,
            ],
            'fill-extrusion-base': [
              'coalesce',
              ['get', 'render_min_height'],
              ['get', 'min_height'],
              0,
            ],
            'fill-extrusion-opacity': 0.86,
            'fill-extrusion-vertical-gradient': true,
          },
        },
        firstSymbolLayerId
      );
    }
    return 'derap-ofm-3d-buildings';
  } catch {
    // Abaikan jika gaya vektor masih dimuatkan
    return undefined;
  }
}

/**
 * Lukis garisan laluan aktif (serta segmen trafik) terus pada permukaan jalan 3D MapLibre GL
 * di bawah lapisan bangunan fill-extrusion supaya laluan duduk 100% sejajar dengan jalan raya
 * dan di celah bangunan 3D walaupun kamera dicondongkan (pitch ~40°).
 * Memulangkan true jika lapisan garisan laluan 3D aktif dan berjaya dilukis pada MapLibre GL.
 */
function syncOpenFreeMap3DRouteOverlay(
  glMap: any,
  route: RouteData | null,
  navigating: boolean,
  showTrafficOverlay: boolean,
  osmandTrafficOverlay: boolean,
  buildingLayerId?: string,
  isPitchedVisible = true
): boolean {
  if (!glMap || typeof glMap.getStyle !== 'function') return false;
  try {
    const style = glMap.getStyle();
    if (!style || !style.sources) return false;

    const emptyCollection = { type: 'FeatureCollection', features: [] as any[] };
    const hasValidRoute = Boolean(
      isPitchedVisible &&
        route &&
        Array.isArray(route.coordinates) &&
        route.coordinates.length > 1
    );
    const routeCoords = hasValidRoute
      ? route!.coordinates.map(([lat, lon]) => [lon, lat])
      : [];
    const routeGeoJson =
      routeCoords.length > 1
        ? {
            type: 'FeatureCollection',
            features: [
              {
                type: 'Feature',
                properties: {},
                geometry: {
                  type: 'LineString',
                  coordinates: routeCoords,
                },
              },
            ],
          }
        : emptyCollection;

    const trafficFeatures =
      hasValidRoute && osmandTrafficOverlay && route?.trafficSegments
        ? route.trafficSegments
            .filter((seg) => seg.coordinates && seg.coordinates.length > 1)
            .map((seg) => ({
              type: 'Feature',
              properties: {
                color:
                  seg.level === 'sesak'
                    ? '#dc2626'
                    : seg.level === 'sederhana'
                    ? '#f59e0b'
                    : '#16a34a',
                width: seg.level === 'lancar' ? 6 : 8,
              },
              geometry: {
                type: 'LineString',
                coordinates: seg.coordinates.map(([lat, lon]) => [lon, lat]),
              },
            }))
        : [];
    const trafficGeoJson = {
      type: 'FeatureCollection',
      features: trafficFeatures,
    };

    const beforeId =
      buildingLayerId && glMap.getLayer(buildingLayerId)
        ? buildingLayerId
        : undefined;

    if (!glMap.getSource('derap-ofm-3d-route-source')) {
      glMap.addSource('derap-ofm-3d-route-source', {
        type: 'geojson',
        data: routeGeoJson,
      });
    } else {
      glMap.getSource('derap-ofm-3d-route-source')?.setData(routeGeoJson);
    }

    if (!glMap.getSource('derap-ofm-3d-traffic-source')) {
      glMap.addSource('derap-ofm-3d-traffic-source', {
        type: 'geojson',
        data: trafficGeoJson,
      });
    } else {
      glMap.getSource('derap-ofm-3d-traffic-source')?.setData(trafficGeoJson);
    }

    if (!glMap.getLayer('derap-ofm-3d-route-glow')) {
      glMap.addLayer(
        {
          id: 'derap-ofm-3d-route-glow',
          type: 'line',
          source: 'derap-ofm-3d-route-source',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': '#10b981',
            'line-width': 14,
            'line-opacity': showTrafficOverlay || osmandTrafficOverlay ? 0.32 : 0,
          },
        },
        beforeId
      );
    } else {
      glMap.setPaintProperty(
        'derap-ofm-3d-route-glow',
        'line-opacity',
        showTrafficOverlay || osmandTrafficOverlay ? 0.32 : 0
      );
      if (beforeId) glMap.moveLayer('derap-ofm-3d-route-glow', beforeId);
    }

    if (!glMap.getLayer('derap-ofm-3d-route-casing')) {
      glMap.addLayer(
        {
          id: 'derap-ofm-3d-route-casing',
          type: 'line',
          source: 'derap-ofm-3d-route-source',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': '#0f172a',
            'line-width': 10,
            'line-opacity': 0.45,
          },
        },
        beforeId
      );
    } else if (beforeId) {
      glMap.moveLayer('derap-ofm-3d-route-casing', beforeId);
    }

    if (!glMap.getLayer('derap-ofm-3d-route-core')) {
      glMap.addLayer(
        {
          id: 'derap-ofm-3d-route-core',
          type: 'line',
          source: 'derap-ofm-3d-route-source',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': navigating ? '#10b981' : '#2563eb',
            'line-width': 6,
            'line-opacity': 0.95,
          },
        },
        beforeId
      );
    } else {
      glMap.setPaintProperty(
        'derap-ofm-3d-route-core',
        'line-color',
        navigating ? '#10b981' : '#2563eb'
      );
      if (beforeId) glMap.moveLayer('derap-ofm-3d-route-core', beforeId);
    }

    if (!glMap.getLayer('derap-ofm-3d-traffic-segments')) {
      glMap.addLayer(
        {
          id: 'derap-ofm-3d-traffic-segments',
          type: 'line',
          source: 'derap-ofm-3d-traffic-source',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': ['get', 'color'],
            'line-width': ['get', 'width'],
            'line-opacity': 0.95,
          },
        },
        beforeId
      );
    } else if (beforeId) {
      glMap.moveLayer('derap-ofm-3d-traffic-segments', beforeId);
    }

    return Boolean(glMap.getLayer('derap-ofm-3d-route-core'));
  } catch {
    // Abaikan jika gaya belum selesai dimuat
    return false;
  }
}

function OpenFreeMapVectorLayer({
  mapType,
  mapDataVersion,
  isOfflineModeActive = false,
  navigating = false,
  is3DMapStageActive = false,
  isAutoLandscape = false,
  driverPosition = null,
  isFollowingGps = false,
  route = null,
  showTrafficOverlay = true,
  osmandTrafficOverlay = true,
  smoothBearingDeg = 0,
  isMapTouched = false,
  on3DPitchedRouteReadyChange,
  onGlMapReady,
  onGlViewSync,
}: {
  mapType: DerapSettings['mapType'];
  mapDataVersion: string;
  isOfflineModeActive?: boolean;
  navigating?: boolean;
  is3DMapStageActive?: boolean;
  isAutoLandscape?: boolean;
  driverPosition?: { lat: number; lon: number } | null;
  isFollowingGps?: boolean;
  route?: RouteData | null;
  showTrafficOverlay?: boolean;
  osmandTrafficOverlay?: boolean;
  smoothBearingDeg?: number;
  isMapTouched?: boolean;
  on3DPitchedRouteReadyChange?: (ready: boolean) => void;
  onGlMapReady?: (glMap: any, leafletMap: L.Map | null) => void;
  onGlViewSync?: () => void;
}) {
  const map = useMap();
  const syncAndResizeGlRef = useRef<(() => void) | null>(null);
  const glMapRef = useRef<any>(null);
  const buildingLayerIdRef = useRef<string | undefined>(undefined);
  const buildingsConfiguredRef = useRef<boolean>(false);
  const lastBearingUpdateTsRef = useRef<number>(0);
  const lastAppliedBearingRef = useRef<number>(0);
  const smoothBearingRef = useRef(smoothBearingDeg);
  smoothBearingRef.current = smoothBearingDeg;
  const isMapTouchedRef = useRef(isMapTouched);
  isMapTouchedRef.current = isMapTouched;
  const navigatingRef = useRef(navigating);
  navigatingRef.current = navigating;
  const routePropsRef = useRef({
    route,
    navigating,
    showTrafficOverlay,
    osmandTrafficOverlay,
  });
  routePropsRef.current = {
    route,
    navigating,
    showTrafficOverlay,
    osmandTrafficOverlay,
  };
  const on3DPitchedRouteReadyChangeRef = useRef(on3DPitchedRouteReadyChange);
  on3DPitchedRouteReadyChangeRef.current = on3DPitchedRouteReadyChange;
  const onGlMapReadyRef = useRef(onGlMapReady);
  onGlMapReadyRef.current = onGlMapReady;
  const onGlViewSyncRef = useRef(onGlViewSync);
  onGlViewSyncRef.current = onGlViewSync;

  useEffect(() => {
    const prevCenter = map.getCenter();
    const prevZoom = map.getZoom();
    map.invalidateSize({ animate: false });
    map.setView(prevCenter, prevZoom, { animate: false });

    const resizeTimer = window.setTimeout(() => {
      map.invalidateSize({ animate: false });
      syncAndResizeGlRef.current?.();
    }, 100);

    const isGlVectorStyle =
      mapType === 'ofm-3d' ||
      mapType === 'ofm-fiord' ||
      mapType === 'ofm-bright';

    // Apabila mod offline aktif atau tiada capaian internet, elakkan cubaan muat turun vektor MapLibre dalam talian
    // supaya lapisan jubin raster Cache Storage di bawah dipaparkan serta-merta dengan warna asal lalai.
    if (
      !isGlVectorStyle ||
      isOfflineModeActive ||
      (typeof navigator !== 'undefined' && !navigator.onLine)
    ) {
      on3DPitchedRouteReadyChangeRef.current?.(false);
      return () => {
        window.clearTimeout(resizeTimer);
      };
    }

    const is3DMode = mapType === 'ofm-3d';

    // Apabila mod Peta 3D OpenFreeMap diaktifkan, tetapkan zoom lalai lebih rapat (zoom 18 = MapLibre 17)
    // dan pusatkan ke titik GPS semasa (jika mengikuti GPS) supaya bangunan 3D & jalan kelihatan jelas serta-merta
    // tanpa pengguna perlu menekan '+' dua kali. Selepas ini butang '+' & '-' kekal berfungsi bebas seperti biasa.
    if (is3DMode) {
      try {
        const targetCenter =
          isFollowingGps && driverPosition
            ? L.latLng(driverPosition.lat, driverPosition.lon)
            : map.getCenter();
        const currentZoom = map.getZoom();
        const targetZoom =
          currentZoom < OFM_3D_DEFAULT_ZOOM ? OFM_3D_DEFAULT_ZOOM : currentZoom;
        map.setView(targetCenter, targetZoom, { animate: false });
      } catch {
        // Abaikan jika peta belum bersedia
      }
    }

    const activeVersion = mapDataVersion || MAP_DATA_VERSION;
    const baseOfmStyleUrl =
      OPENFREEMAP_STYLE_URLS[mapType as keyof typeof OPENFREEMAP_STYLE_URLS] ||
      OPENFREEMAP_STYLE_URLS['ofm-3d'];
    const primaryStyleUrl = is3DMode
      ? baseOfmStyleUrl
      : `${baseOfmStyleUrl}?v=${encodeURIComponent(activeVersion)}`;

    let isCancelled = false;
    let glLayer: L.MaplibreGL | null = null;
    let cleanupListeners: (() => void) | null = null;

    const getDesired3DPitch = () => {
      if (!is3DMode) return 0;
      const z = map.getZoom();
      return z >= OFM_3D_MIN_PITCH_LEAFLET_ZOOM ? OFM_3D_TARGET_PITCH_DEG : 0;
    };

    const mountGlLayer = (styleSource: any) => {
      if (isCancelled) return;
      let hasStyleLoaded = false;

      try {
        const initialPitch = getDesired3DPitch();
        glLayer = maplibreGL({
          style: styleSource,
          maxTileCacheSize: 16,
          fadeDuration: 0,
          trackResize: false,
          ...(is3DMode
            ? {
                pitch: initialPitch,
                bearing: 0,
                maxPitch: 55,
                dragRotate: false,
                touchPitch: false,
              }
            : {}),
        } as any);

        // Lindungi semua kaedah dalaman @maplibre/maplibre-gl-leaflet terhadap ralat null this._map (getZoom)
        // termasuk _transitionEnd (requestAnimFrame), _throttledUpdate, _update, _transformGL, _pinchZoom, _animateZoom, _zoomEnd & _resize.
        const glLayerAny = glLayer as any;
        const isGlLayerAlive = () =>
          !isCancelled &&
          Boolean(glLayerAny._map) &&
          Boolean(glLayerAny._glMap);

        const origGlUpdate =
          typeof glLayerAny._update === 'function'
            ? glLayerAny._update.bind(glLayerAny)
            : null;
        const origGlResize =
          typeof glLayerAny._resize === 'function'
            ? glLayerAny._resize.bind(glLayerAny)
            : null;
        const origGlTransform =
          typeof glLayerAny._transformGL === 'function'
            ? glLayerAny._transformGL.bind(glLayerAny)
            : null;
        const origGlPinchZoom =
          typeof glLayerAny._pinchZoom === 'function'
            ? glLayerAny._pinchZoom.bind(glLayerAny)
            : null;
        const origGlAnimateZoom =
          typeof glLayerAny._animateZoom === 'function'
            ? glLayerAny._animateZoom.bind(glLayerAny)
            : null;
        const origGlZoomEnd =
          typeof glLayerAny._zoomEnd === 'function'
            ? glLayerAny._zoomEnd.bind(glLayerAny)
            : null;

        if (origGlUpdate) {
          glLayerAny._update = function safeGlUpdate(...args: unknown[]) {
            if (!isGlLayerAlive()) return;
            const res = origGlUpdate(...args);
            if (is3DMode) {
              onGlViewSyncRef.current?.();
            }
            return res;
          };
          const updateInterval =
            typeof glLayerAny.options?.updateInterval === 'number'
              ? glLayerAny.options.updateInterval
              : 32;
          glLayerAny._throttledUpdate = L.Util.throttle(
            glLayerAny._update,
            updateInterval,
            glLayerAny
          );
        }
        if (origGlResize) {
          glLayerAny._resize = function safeGlResize(...args: unknown[]) {
            if (!isGlLayerAlive()) return;
            return origGlResize(...args);
          };
        }
        if (origGlTransform) {
          glLayerAny._transformGL = function safeGlTransformGL(...args: unknown[]) {
            if (!isGlLayerAlive()) return;
            return origGlTransform(...args);
          };
        }
        if (origGlPinchZoom) {
          glLayerAny._pinchZoom = function safeGlPinchZoom(...args: unknown[]) {
            if (!isGlLayerAlive()) return;
            return origGlPinchZoom(...args);
          };
        }
        if (origGlAnimateZoom) {
          glLayerAny._animateZoom = function safeGlAnimateZoom(...args: unknown[]) {
            if (!isGlLayerAlive() || !glLayerAny._glMap._actualCanvas) return;
            return origGlAnimateZoom(...args);
          };
        }
        if (origGlZoomEnd) {
          glLayerAny._zoomEnd = function safeGlZoomEnd(...args: unknown[]) {
            if (!isGlLayerAlive() || !glLayerAny._glMap._actualCanvas) return;
            return origGlZoomEnd(...args);
          };
        }
        glLayerAny._transitionEnd = function safeGlTransitionEnd() {
          if (!isGlLayerAlive()) return;
          L.Util.requestAnimFrame(() => {
            if (!isGlLayerAlive()) return;
            try {
              const zoom = glLayerAny._map.getZoom();
              const center = glLayerAny._map.getCenter();
              const offset = glLayerAny._map.latLngToContainerPoint(
                glLayerAny._map.getBounds().getNorthWest()
              );
              glLayerAny._resizeContainer?.();
              if (glLayerAny._glMap._actualCanvas) {
                L.DomUtil.setTransform(
                  glLayerAny._glMap._actualCanvas,
                  offset,
                  1
                );
              }
              glLayerAny._glMap.once('moveend', () => {
                if (!isGlLayerAlive()) return;
                glLayerAny._zoomEnd?.();
              });
              glLayerAny._glMap.jumpTo({
                center,
                zoom: zoom - 1,
              });
            } catch {
              // Abaikan ralat sementara jika layer sudah dinyahlekap
            }
          }, glLayerAny);
        };

        glLayer.addTo(map);

        const container = glLayer.getContainer?.();
        const initialSize =
          (typeof glLayerAny.getSize === 'function'
            ? glLayerAny.getSize()
            : null) || map.getSize();
        if (container) {
          container.style.position = 'absolute';
          container.style.left = '0';
          container.style.top = '0';
          if (initialSize.x > 0 && initialSize.y > 0) {
            container.style.width = `${initialSize.x}px`;
            container.style.height = `${initialSize.y}px`;
          }
          container.style.zIndex = '5';
          container.style.pointerEvents = 'none';
          container.style.opacity = '0';
          container.style.transition = 'none';
        }

        const glMap = glLayer.getMaplibreMap?.();
        glMapRef.current = glMap || null;
        if (is3DMode) {
          onGlMapReadyRef.current?.(glMap || null, map);
        }

        try {
          if (glMap && typeof (glMap as any)._fadeDuration !== 'undefined') {
            (glMap as any)._fadeDuration = 0;
          }
          if (is3DMode && glMap) {
            glMap.setMaxPitch?.(55);
            glMap.dragRotate?.disable?.();
            glMap.touchZoomRotate?.disableRotation?.();
            glMap.touchPitch?.disable?.();
            glMap.keyboard?.disableRotation?.();
            glMap.setBearing?.(0);
            glMap.rotateTo?.(0, { duration: 0 });
            glMap.setPitch?.(initialPitch);
          }
        } catch {
          // Abaikan jika sifat dalaman tidak boleh diakses
        }

        // Kemas kini sudut pitch secara ringan apabila zoom melepasi ambang 3D
        const apply3DPitch = () => {
          if (!is3DMode || !glMap || isCancelled) return;
          try {
            const desiredPitch = getDesired3DPitch();
            if (
              typeof glMap.getPitch === 'function' &&
              Math.abs(glMap.getPitch() - desiredPitch) > 1.0
            ) {
              glMap.setPitch(desiredPitch);
            }
            const hasGlRouteLayer = Boolean(
              hasStyleLoaded && glMap.getLayer?.('derap-ofm-3d-route-core')
            );
            on3DPitchedRouteReadyChangeRef.current?.(hasGlRouteLayer);
            onGlViewSyncRef.current?.();
          } catch {
            // Abaikan ralat penyelarasan sementara
          }
        };

        // Penyelarasan pandangan apabila gerakan/zoom selesai (moveend / zoomend / viewreset)
        // Elakkan pemanggilan semasa move berterusan atau pemanggilan semula lapisan bangunan yang berat
        const syncGlView = () => {
          if (
            !isGlLayerAlive() ||
            (typeof document !== 'undefined' && document.visibilityState === 'hidden')
          ) {
            return;
          }
          try {
            if (is3DMode && glMap) {
              const desiredPitch = getDesired3DPitch();
              if (
                typeof glMap.getPitch === 'function' &&
                Math.abs(glMap.getPitch() - desiredPitch) > 1.0
              ) {
                glMap.setPitch(desiredPitch);
              }
              // Jika lapisan garisan laluan hilang selepas gaya dimuatkan semula, tambah semula sekali sahaja
              if (
                hasStyleLoaded &&
                routePropsRef.current.route &&
                !glMap.getLayer?.('derap-ofm-3d-route-core')
              ) {
                const rp = routePropsRef.current;
                const routeOk = syncOpenFreeMap3DRouteOverlay(
                  glMap,
                  rp.route,
                  rp.navigating,
                  rp.showTrafficOverlay,
                  rp.osmandTrafficOverlay,
                  buildingLayerIdRef.current,
                  true
                );
                on3DPitchedRouteReadyChangeRef.current?.(routeOk);
              }
              onGlViewSyncRef.current?.();
            }
          } catch {
            // Abaikan ralat penyelarasan sementara
          }
        };

        const syncAndResizeGl = () => {
          if (
            !isGlLayerAlive() ||
            (typeof document !== 'undefined' && document.visibilityState === 'hidden')
          ) {
            return;
          }
          try {
            const size =
              (typeof glLayerAny.getSize === 'function'
                ? glLayerAny.getSize()
                : null) || map.getSize();
            if (container && size.x > 0 && size.y > 0) {
              container.style.width = `${size.x}px`;
              container.style.height = `${size.y}px`;
            }
            glLayerAny._resizeContainer?.();
            glMap?.resize?.();
            apply3DPitch();
          } catch {
            // Abaikan ralat penyelarasan saiz sementara
          }
        };
        syncAndResizeGlRef.current = syncAndResizeGl;

        const handleVisibilityChange = () => {
          if (typeof document === 'undefined' || isCancelled) return;
          if (document.visibilityState === 'hidden') {
            try {
              glMap?.stop?.();
            } catch {
              // Abaikan
            }
          } else {
            syncAndResizeGl();
          }
        };

        document.addEventListener('visibilitychange', handleVisibilityChange);
        // HANYA dengar event penyudah (moveend, zoomend, viewreset, resize)
        // JANGAN dengar 'move' berterusan untuk mengelakkan banjir WebGL dan pembekuan skrin semasa navigasi
        map.on('moveend', syncGlView);
        map.on('zoomend', syncGlView);
        map.on('viewreset', syncGlView);
        map.on('resize', syncAndResizeGl);

        let resizeObserver: ResizeObserver | null = null;
        if (typeof ResizeObserver !== 'undefined') {
          const mapContainerEl = map.getContainer();
          if (mapContainerEl) {
            resizeObserver = new ResizeObserver(() => {
              syncAndResizeGl();
            });
            resizeObserver.observe(mapContainerEl);
          }
        }

        if (glMap && typeof glMap.on === 'function') {
          const handleStyleLoad = () => {
            if (isCancelled) return;
            hasStyleLoaded = true;
            if (container) {
              container.style.opacity = '1';
            }
            // Konfigurasi lapisan bangunan 3D fill-extrusion SEKALI SAHAJA apabila gaya siap dimuatkan
            if (!buildingsConfiguredRef.current) {
              const buildingId = ensureOpenFreeMap3DBuildingsLayer(glMap);
              buildingLayerIdRef.current = buildingId;
              buildingsConfiguredRef.current = true;
            }
            syncRoadShieldTypography(glMap, navigatingRef.current);
            const rp = routePropsRef.current;
            const routeOk = syncOpenFreeMap3DRouteOverlay(
              glMap,
              rp.route,
              rp.navigating,
              rp.showTrafficOverlay,
              rp.osmandTrafficOverlay,
              buildingLayerIdRef.current,
              true
            );
            on3DPitchedRouteReadyChangeRef.current?.(routeOk);
            apply3DPitch();
            syncAndResizeGl();
          };

          const handleTileOrStyleError = () => {
            if (hasStyleLoaded) {
              return;
            }
            if (container) {
              container.style.opacity = '0';
            }
            on3DPitchedRouteReadyChangeRef.current?.(false);
          };

          glMap.on('load', handleStyleLoad);
          glMap.on('style.load', handleStyleLoad);
          glMap.on('error', handleTileOrStyleError);
          if (typeof glMap.isStyleLoaded === 'function' && glMap.isStyleLoaded()) {
            handleStyleLoad();
          }
        }

        cleanupListeners = () => {
          isCancelled = true;
          syncAndResizeGlRef.current = null;
          glMapRef.current = null;
          buildingLayerIdRef.current = undefined;
          buildingsConfiguredRef.current = false;
          on3DPitchedRouteReadyChangeRef.current?.(false);
          if (is3DMode) {
            onGlMapReadyRef.current?.(null, null);
          }
          resizeObserver?.disconnect();
          document.removeEventListener('visibilitychange', handleVisibilityChange);
          map.off('moveend', syncGlView);
          map.off('zoomend', syncGlView);
          map.off('viewreset', syncGlView);
          map.off('resize', syncAndResizeGl);
          if (glLayer && map.hasLayer(glLayer)) {
            try {
              map.removeLayer(glLayer);
            } catch {
              // Abaikan ralat semasa pembersihan layer
            }
          }
        };
      } catch {
        on3DPitchedRouteReadyChangeRef.current?.(false);
      }
    };

    mountGlLayer(primaryStyleUrl);

    return () => {
      isCancelled = true;
      window.clearTimeout(resizeTimer);
      cleanupListeners?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapType, mapDataVersion, isOfflineModeActive, map]);

  // Kemas kini tipografi Route Shield / Highway Badge pada lapisan vektor MapLibre apabila status navigasi berubah
  useEffect(() => {
    const isGlVectorStyle =
      mapType === 'ofm-3d' ||
      mapType === 'ofm-fiord' ||
      mapType === 'ofm-bright';
    if (!isGlVectorStyle || isOfflineModeActive) return;
    if (glMapRef.current) {
      syncRoadShieldTypography(glMapRef.current, navigating);
    }
  }, [mapType, isOfflineModeActive, navigating]);

  // Kemas kini garisan laluan 3D & trafik dalam MapLibre GL secara langsung apabila laluan atau status navigasi berubah (HANYA untuk ofm-3d)
  useEffect(() => {
    if (mapType !== 'ofm-3d' || isOfflineModeActive) {
      on3DPitchedRouteReadyChangeRef.current?.(false);
      return;
    }
    const glMap = glMapRef.current;
    if (!glMap) {
      on3DPitchedRouteReadyChangeRef.current?.(false);
      return;
    }
    const routeOk = syncOpenFreeMap3DRouteOverlay(
      glMap,
      route,
      navigating,
      showTrafficOverlay,
      osmandTrafficOverlay,
      buildingLayerIdRef.current,
      true
    );
    on3DPitchedRouteReadyChangeRef.current?.(routeOk);
    onGlViewSyncRef.current?.();
  }, [
    mapType,
    isOfflineModeActive,
    route,
    navigating,
    showTrafficOverlay,
    osmandTrafficOverlay,
    map,
  ]);

  // Selaraskan bearing/putaran peta 3D mengikut arah haluan (Head-Up) secara terus & ringan dengan had throttling
  useEffect(() => {
    if (mapType !== 'ofm-3d' || isOfflineModeActive) return;
    const glMap = glMapRef.current;
    if (
      !glMap ||
      typeof glMap.getBearing !== 'function' ||
      typeof glMap.setBearing !== 'function'
    ) {
      return;
    }

    if (isMapTouched) {
      // Jeda auto-rotate apabila pengguna sedang menyentuh/menyeret peta
      return;
    }

    const desiredBearing = navigating ? smoothBearingDeg : 0;
    const currentBearing = glMap.getBearing();
    const diff =
      ((((desiredBearing - currentBearing) % 360) + 540) % 360) - 180;

    // Hanya kemas kini jika beza sudut >= 2.0 darjah dan di-throttle sekurang-kurangnya 180ms
    const now = Date.now();
    if (Math.abs(diff) < 2.0) return;
    if (now - lastBearingUpdateTsRef.current < 180) return;

    lastBearingUpdateTsRef.current = now;
    lastAppliedBearingRef.current = desiredBearing;

    try {
      glMap.setBearing(desiredBearing);
      onGlViewSyncRef.current?.();
    } catch {
      // Abaikan jika glMap belum bersedia
    }
  }, [
    mapType,
    isOfflineModeActive,
    navigating,
    isMapTouched,
    smoothBearingDeg,
  ]);

  // Selaraskan saiz kanvas WebGL OpenFreeMap serta-merta apabila pentas peta bertukar
  // (contohnya semasa memasuki/keluar navigasi aktif atau perubahan orientasi landskap)
  useEffect(() => {
    const syncStage = () => {
      try {
        map.invalidateSize({ animate: false, pan: false });
      } catch {
        // Abaikan
      }
      syncAndResizeGlRef.current?.();
    };

    syncStage();
    const t1 = window.setTimeout(syncStage, 120);
    const t2 = window.setTimeout(syncStage, 340);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [navigating, is3DMapStageActive, isAutoLandscape, map]);

  return null;
}

// Pusat lalai: Melaka / Malaysia
export const DEFAULT_MALAYSIA_CENTER: [number, number] = [2.2065, 102.2505];

// Kira arah hadapan (Head-Towards bearing) pemandu berdasarkan GPS langsung atau garisan laluan di hadapan
export function computeHeadTowardsBearing(
  driverLat: number,
  driverLon: number,
  route: RouteData | null,
  gpsHeading: number | null,
  speedKmh: number | null,
  stepIndex: number
): number {
  // Jika pemandu sedang bergerak dan peranti membekalkan kompas/heading GPS yang sah
  if (
    gpsHeading !== null &&
    gpsHeading !== undefined &&
    Number.isFinite(gpsHeading) &&
    (speedKmh === null || speedKmh === undefined || speedKmh > 1)
  ) {
    return ((gpsHeading % 360) + 360) % 360;
  }

  // Cari titik terdekat pada koordinat laluan OSRM dan kira arah ke titik hadapan
  if (route && route.coordinates.length >= 2) {
    let closestIdx = 0;
    let minDist = Infinity;

    for (let i = 0; i < route.coordinates.length; i++) {
      const [cLat, cLon] = route.coordinates[i];
      const d = getDistanceMeters(driverLat, driverLon, cLat, cLon);
      if (d < minDist) {
        minDist = d;
        closestIdx = i;
      }
    }

    const basePt = route.coordinates[closestIdx];
    let targetPt =
      route.coordinates[Math.min(closestIdx + 1, route.coordinates.length - 1)];

    for (let j = closestIdx + 1; j < route.coordinates.length; j++) {
      const candidate = route.coordinates[j];
      if (getDistanceMeters(basePt[0], basePt[1], candidate[0], candidate[1]) >= 8) {
        targetPt = candidate;
        break;
      }
    }

    if (
      basePt &&
      targetPt &&
      (basePt[0] !== targetPt[0] || basePt[1] !== targetPt[1])
    ) {
      return calculateBearing(basePt[0], basePt[1], targetPt[0], targetPt[1]);
    }

    const targetStep = route.steps[stepIndex] || route.steps[0];
    if (targetStep) {
      return calculateBearing(
        driverLat,
        driverLon,
        targetStep.location[0],
        targetStep.location[1]
      );
    }
  }

  if (gpsHeading !== null && gpsHeading !== undefined && Number.isFinite(gpsHeading)) {
    return ((gpsHeading % 360) + 360) % 360;
  }

  return 0;
}

export function getCardinalLabelMalay(deg: number): string {
  const normalized = ((deg % 360) + 360) % 360;
  const dirs = ['U', 'TL', 'T', 'TG', 'S', 'BD', 'B', 'BL'];
  return dirs[Math.round(normalized / 45) % 8];
}

// Ikon Penanda Lokasi Mula (Biru) — menyokong counter-rotation supaya teks kekal tegak semasa peta berputar
function createStartMarkerIcon(counterRotateDeg = 0) {
  return L.divIcon({
    className: 'custom-div-icon',
    html: `
      <div style="display:flex;flex-direction:column;align-items:center;transform:rotate(${counterRotateDeg}deg);transform-origin:center 38px;">
        <div style="background:#2563eb;color:#ffffff;font-weight:800;font-size:10px;padding:2px 7px;border-radius:9999px;border:2px solid #ffffff;box-shadow:0 4px 10px rgba(15,23,42,0.35);white-space:nowrap;margin-bottom:3px;">
          MULA
        </div>
        <div style="width:18px;height:18px;border-radius:9999px;background:#2563eb;border:3.5px solid #ffffff;box-shadow:0 3px 8px rgba(15,23,42,0.4);"></div>
      </div>
    `,
    iconSize: [60, 44],
    iconAnchor: [30, 38],
    popupAnchor: [0, -34],
  });
}

// Ikon Penanda Perhentian (A)
function createWaypointMarkerIcon(counterRotateDeg = 0) {
  return L.divIcon({
    className: 'custom-div-icon',
    html: `
      <div style="display:flex;flex-direction:column;align-items:center;transform:rotate(${counterRotateDeg}deg);">
        <div style="width:26px;height:26px;border-radius:9999px;background:#ffffff;color:#0f172a;font-weight:800;font-size:13px;border:2.5px solid #0f172a;box-shadow:0 4px 10px rgba(15,23,42,0.35);display:flex;align-items:center;justify-content:center;">
          A
        </div>
      </div>
    `,
    iconSize: [26, 26],
    iconAnchor: [13, 13],
    popupAnchor: [0, -14],
  });
}

// Ikon Penanda Destinasi (Pin Merah)
function createDestinationMarkerIcon(counterRotateDeg = 0) {
  return L.divIcon({
    className: 'custom-div-icon',
    html: `
      <div style="display:flex;flex-direction:column;align-items:center;transform:rotate(${counterRotateDeg}deg);transform-origin:center 40px;">
        <div style="background:#dc2626;color:#ffffff;font-weight:800;font-size:10px;padding:2px 8px;border-radius:9999px;border:2px solid #ffffff;box-shadow:0 4px 10px rgba(15,23,42,0.35);white-space:nowrap;margin-bottom:3px;">
          DESTINASI
        </div>
        <div style="width:20px;height:20px;border-radius:9999px;background:#dc2626;border:4px solid #ffffff;box-shadow:0 4px 10px rgba(15,23,42,0.45);"></div>
      </div>
    `,
    iconSize: [80, 46],
    iconAnchor: [40, 40],
    popupAnchor: [0, -36],
  });
}

// Ikon Kenderaan 3D kini diuruskan sepenuhnya oleh komponen Smooth3DVehicleMarker dalam Vehicle3DMarker.tsx

// Ikon Amaran Cuaca Laluan Kecil Berkelip Selama 10 Minit (Hujan Lebat / Banjir Kilat)
function createRouteWeatherWarningIcon(
  warning: RouteWeatherWarning,
  counterRotateDeg = 0
) {
  const isFlood = warning.type === 'flood';
  const bg = isFlood ? '#dc2626' : '#0284c7';
  const badgeText = isFlood ? 'BANJIR' : 'HUJAN';

  const svgSymbol = isFlood
    ? `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2 15c1.67-1.33 3.33-1.33 5 0 1.67 1.33 3.33 1.33 5 0 1.67-1.33 3.33-1.33 5 0 1.67 1.33 3.33 1.33 5 0"/><path d="M2 19c1.67-1.33 3.33-1.33 5 0 1.67 1.33 3.33 1.33 5 0 1.67-1.33 3.33-1.33 5 0 1.67 1.33 3.33 1.33 5 0"/><path d="M12 3L4 11h16L12 3z"/></svg>`
    : `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242"/><path d="M16 14v6"/><path d="M8 14v6"/><path d="M12 16v6"/></svg>`;

  return L.divIcon({
    className: 'custom-div-icon',
    html: `
      <div style="display:flex;flex-direction:column;align-items:center;transform:rotate(${counterRotateDeg}deg);">
        <div class="derap-weather-blink" style="display:flex;align-items:center;gap:4px;background:${bg};color:#ffffff;font-weight:900;font-size:9px;padding:3px 7px;border-radius:9999px;border:2px solid #fef08a;box-shadow:0 0 12px ${bg}, 0 4px 10px rgba(15,23,42,0.55);white-space:nowrap;letter-spacing:0.03em;">
          ${svgSymbol}
          <span>${badgeText}</span>
        </div>
        <div style="width:0;height:0;border-left:5px solid transparent;border-right:5px solid transparent;border-top:6px solid #fef08a;margin-top:-1px;"></div>
      </div>
    `,
    iconSize: [78, 34],
    iconAnchor: [39, 32],
    popupAnchor: [0, -28],
  });
}

// Ikon Belokan Semasa
const activeStepIcon = L.divIcon({
  className: 'custom-div-icon',
  html: `
    <div style="width:16px;height:16px;border-radius:9999px;background:#f59e0b;border:3px solid #ffffff;box-shadow:0 2px 8px rgba(15,23,42,0.4);"></div>
  `,
  iconSize: [16, 16],
  iconAnchor: [8, 8],
});

// Ikon Catatan Laporan Tempatan (Gaya Waze)
function createReportIcon(
  category: LocalReport['category'],
  counterRotateDeg = 0
) {
  const colorMap: Record<LocalReport['category'], string> = {
    traffic: '#f97316',
    police: '#2563eb',
    accident: '#dc2626',
    hazard: '#eab308',
    weather: '#0d9488',
    gas_price: '#16a34a',
    map_issue: '#ef4444',
    camera: '#64748b',
    road_closed: '#ea580c',
  };
  const bg = colorMap[category] || '#f59e0b';

  return L.divIcon({
    className: 'custom-div-icon',
    html: `
      <div style="display:flex;flex-direction:column;align-items:center;transform:rotate(${counterRotateDeg}deg);">
        <div style="width:28px;height:28px;border-radius:9999px;background:${bg};border:2.5px solid #ffffff;box-shadow:0 3px 10px rgba(15,23,42,0.35);display:flex;align-items:center;justify-content:center;color:#ffffff;font-weight:800;font-size:13px;">
          !
        </div>
      </div>
    `,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    popupAnchor: [0, -14],
  });
}

// Ikon Kesesakan Lalu Lintas Masa Sebenar "OsmAnd Overlay"
function createOsmandCongestionIcon(
  level: 'sederhana' | 'sesak',
  speedKmh: number,
  counterRotateDeg = 0
) {
  const bg = level === 'sesak' ? '#dc2626' : '#d97706';
  const label = level === 'sesak' ? `SESAK ${speedKmh}km/j` : `${speedKmh}km/j`;
  return L.divIcon({
    className: 'custom-div-icon',
    html: `
      <div style="display:flex;flex-direction:column;align-items:center;transform:rotate(${counterRotateDeg}deg);">
        <div style="background:${bg};color:#ffffff;font-weight:800;font-size:9px;padding:2px 6px;border-radius:6px;border:1.5px solid #ffffff;box-shadow:0 3px 8px rgba(15,23,42,0.45);white-space:nowrap;letter-spacing:0.02em;">
          ${label}
        </div>
      </div>
    `,
    iconSize: [74, 22],
    iconAnchor: [37, 11],
    popupAnchor: [0, -12],
  });
}

function escapeCardHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getSearchCategoryPinSvg(category: SearchAlongRouteCategoryId): string {
  switch (category) {
    case 'gas':
      return '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M3 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18"/><path d="M3 22h12"/><path d="M15 9h2a2 2 0 0 1 2 2v7a2 2 0 0 0 4 0v-7l-3-3"/><path d="M7 7h4v4H7z"/></svg>';
    case 'ev_charging':
      return '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>';
    case 'toilet':
      return '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="5" r="2"/><path d="M6 9h4l-1 6H7l-1-6z"/><path d="M8 15v6"/><circle cx="17" cy="5" r="2"/><path d="M15 9h4v5h-4z"/><path d="M17 14v7"/></svg>';
    case 'atm':
      return '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="20" height="14" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/><line x1="6" y1="15" x2="10" y2="15"/></svg>';
    case 'clinic':
      return '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14"/><path d="M5 12h14"/></svg>';
    case 'mosque':
      return '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3c2 2.5 5 4.2 5 8v10H7V11c0-3.8 3-5.5 5-8Z"/><path d="M3 21h18"/><path d="M10 21v-5a2 2 0 0 1 4 0v5"/></svg>';
    case 'restaurant':
    default:
      return '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2v0a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/></svg>';
  }
}

// Kad Panggilan POI Gaya Google Maps (POI Callout Card + Pin Bulatan Merah Kategori)
function createSearchAlongRouteCalloutIcon(
  poi: SearchAlongRoutePoi,
  isSelected: boolean
) {
  const titleText = escapeCardHtml(
    poi.place.shortName || poi.place.name || 'Hentian'
  );
  const ratingStr = poi.rating.toFixed(1);
  const detourLabel = `+${Math.max(1, poi.detourMinutes)} min`;
  const pinSvg = getSearchCategoryPinSvg(poi.category);

  const cardBorder = isSelected
    ? 'border:2.5px solid #2563eb;box-shadow:0 0 0 2px #0f172a, 0 8px 20px rgba(37,99,235,0.45);transform:scale(1.05);'
    : 'border:1.5px solid #cbd5e1;box-shadow:0 4px 12px rgba(15,23,42,0.28);';
  const pointerBorderTop = isSelected ? '#2563eb' : '#ffffff';
  const pinStyle = isSelected
    ? 'width:32px;height:32px;background:#dc2626;border:3px solid #2563eb;box-shadow:0 0 0 2px #ffffff, 0 4px 12px rgba(15,23,42,0.45);'
    : 'width:28px;height:28px;background:#dc2626;border:2.5px solid #ffffff;box-shadow:0 3px 10px rgba(15,23,42,0.38);';

  return L.divIcon({
    className: 'custom-div-icon',
    html: `
      <div style="display:flex;flex-direction:column;align-items:center;font-family:Arial,Helvetica,sans-serif;cursor:pointer;">
        <div class="bg-white rounded-lg shadow-md p-2" style="background:#ffffff;border-radius:8px;padding:6px 8px;min-width:118px;max-width:162px;text-align:left;${cardBorder}">
          <div style="font-weight:800;font-size:12px;line-height:1.25;color:#0f172a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
            ${titleText}
          </div>
          <div style="display:flex;align-items:center;gap:3px;margin-top:2px;font-size:11px;line-height:1.15;">
            <span style="font-weight:800;color:#0f172a;">${ratingStr}</span>
            <span style="color:#f97316;font-size:11px;letter-spacing:0.4px;">★★★★★</span>
          </div>
          <div style="margin-top:2px;font-size:11px;font-weight:700;color:#374151;line-height:1.15;">
            ${detourLabel}
          </div>
        </div>
        <div style="width:0;height:0;border-left:6px solid transparent;border-right:6px solid transparent;border-top:6px solid ${pointerBorderTop};margin-top:-1px;margin-bottom:2px;"></div>
        <div style="${pinStyle}border-radius:9999px;display:flex;align-items:center;justify-content:center;">
          ${pinSvg}
        </div>
      </div>
    `,
    iconSize: [172, 102],
    iconAnchor: [86, 88],
    popupAnchor: [0, -90],
  });
}

interface MapControllerProps {
  route: RouteData | null;
  driverPosition: { lat: number; lon: number } | null;
  navigating: boolean;
  isFollowingGps: boolean;
  headTowardsBearingDeg: number;
  onUserDragMap: () => void;
  onMapDragStart?: () => void;
  onMapDragEnd?: () => void;
  onMapClickPoint: (lat: number, lon: number) => void;
  externalCenterCommand: {
    lat: number;
    lon: number;
    zoom?: number;
    ts: number;
  } | null;
  zoomDeltaCommand: { delta: number; ts: number } | null;
  batterySaverActive?: boolean;
  isMapTouched?: boolean;
  onZoomButtonTouched?: () => void;
  isAutoLandscape?: boolean;
  isSearchAlongRouteActive?: boolean;
  searchAlongRoutePois?: SearchAlongRoutePoi[];
  searchAlongRouteFitVersion?: number;
  previewDetourCoordinates?: [number, number][] | null;
  enableHomePinPointTap?: boolean;
  onStrictPinPointTap?: (lat: number, lon: number) => void;
  mapType?: DerapSettings['mapType'];
}

const MAX_NAVIGATION_ZOOM = 19;

function MapController({
  route,
  driverPosition,
  navigating,
  headTowardsBearingDeg,
  onUserDragMap,
  onMapDragStart,
  onMapDragEnd,
  onMapClickPoint,
  externalCenterCommand,
  zoomDeltaCommand,
  enableHomePinPointTap = false,
  onStrictPinPointTap,
  isMapTouched = false,
  onZoomButtonTouched,
  isAutoLandscape = false,
  isSearchAlongRouteActive = false,
  searchAlongRoutePois = [],
  searchAlongRouteFitVersion = 0,
  previewDetourCoordinates = null,
  mapType,
}: MapControllerProps) {
  const map = useMap();
  const bearingRef = useRef<number>(0);
  const navigatingRef = useRef<boolean>(navigating);
  const searchAlongRouteActiveRef = useRef<boolean>(isSearchAlongRouteActive);
  const driverPositionRef = useRef<{ lat: number; lon: number } | null>(
    driverPosition
  );
  const lastViewUpdateMsRef = useRef<number>(0);
  const lastManualCenterTsRef = useRef<number>(0);
  const lastFittedRouteKeyRef = useRef<string>('');
  const lastProcessedZoomTsRef = useRef<number>(0);
  const lastSearchFitVersionRef = useRef<number>(0);

  useEffect(() => {
    bearingRef.current =
      navigating && !isSearchAlongRouteActive && mapType !== 'ofm-3d'
        ? headTowardsBearingDeg
        : 0;
    navigatingRef.current = navigating;
    searchAlongRouteActiveRef.current = isSearchAlongRouteActive;
    driverPositionRef.current = driverPosition;
  }, [
    navigating,
    isSearchAlongRouteActive,
    headTowardsBearingDeg,
    driverPosition,
    mapType,
  ]);

  // Laraskan saiz kontena peta apabila bertukar antara mod Potret dan Landskap Android Auto (2/3 Kanan)
  useEffect(() => {
    map.invalidateSize({ animate: false, pan: false });
    const t1 = window.setTimeout(() => {
      map.invalidateSize({ animate: false, pan: false });
      if (
        navigatingRef.current &&
        !searchAlongRouteActiveRef.current &&
        driverPositionRef.current
      ) {
        map.setView(
          [driverPositionRef.current.lat, driverPositionRef.current.lon],
          MAX_NAVIGATION_ZOOM,
          { animate: false }
        );
      } else if (route && route.coordinates.length > 1 && !navigatingRef.current) {
        const bounds = L.latLngBounds(route.coordinates);
        map.fitBounds(bounds, {
          paddingTopLeft: [36, 50],
          paddingBottomRight: [36, 80],
          maxZoom: 16,
        });
      }
    }, 120);
    const t2 = window.setTimeout(() => {
      map.invalidateSize({ animate: false, pan: false });
    }, 320);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [isAutoLandscape, map, route]);

  // Laraskan vektor heretan (drag) & klik peta supaya sepadan dengan putaran Head-Towards
  useEffect(() => {
    const draggable = (map.dragging as any)?._draggable;
    if (!draggable) return;

    const handlePreDrag = () => {
      if (!navigatingRef.current) return;
      const deg = bearingRef.current;
      if (!deg) return;
      if (!draggable._newPos || !draggable._startPos) return;
      const offset =
        draggable._offset || draggable._newPos.subtract(draggable._startPos);
      if (!offset || typeof offset.x !== 'number' || typeof offset.y !== 'number') {
        return;
      }
      const rad = (deg * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const dx = offset.x;
      const dy = offset.y;
      const rx = dx * cos - dy * sin;
      const ry = dx * sin + dy * cos;
      draggable._newPos = draggable._startPos.add(L.point(rx, ry));
    };

    draggable.on('predrag', handlePreDrag);

    const origMouseEventToContainerPoint =
      map.mouseEventToContainerPoint.bind(map);

    map.mouseEventToContainerPoint = function (e: MouseEvent) {
      if (!navigatingRef.current) {
        return origMouseEventToContainerPoint(e);
      }
      const container = map.getContainer();
      const rect = container.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;
      const dx = e.clientX - centerX;
      const dy = e.clientY - centerY;
      const rad = (bearingRef.current * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const rx = dx * cos - dy * sin;
      const ry = dx * sin + dy * cos;
      return L.point(
        container.clientWidth / 2 + rx,
        container.clientHeight / 2 + ry
      );
    };

    return () => {
      draggable.off('predrag', handlePreDrag);
      map.mouseEventToContainerPoint = origMouseEventToContainerPoint;
    };
  }, [map]);

  // Apabila bertukar masuk/keluar mod navigasi, kemas kini saiz kontena peta dan maksimumkan zoom in (MAX_NAVIGATION_ZOOM = 19)
  useEffect(() => {
    map.stop();
    map.invalidateSize({ animate: false, pan: false });

    if (navigating && !isSearchAlongRouteActive && driverPosition) {
      map.setView(
        [driverPosition.lat, driverPosition.lon],
        MAX_NAVIGATION_ZOOM,
        { animate: false }
      );
    }

    const timer = window.setTimeout(() => {
      map.invalidateSize({ animate: false, pan: false });
      if (navigating && !isSearchAlongRouteActive && driverPosition) {
        map.setView(
          [driverPosition.lat, driverPosition.lon],
          MAX_NAVIGATION_ZOOM,
          { animate: false }
        );
      }
    }, 110);

    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigating, isSearchAlongRouteActive, map]);

  // Sebelum navigasi bermula, paparkan keseluruhan laluan HANYA apabila laluan baharu dipilih
  // dan JANGAN ganggu jika pengguna baru sahaja menekan Butang Lokasi Semasa (Recenter)
  useEffect(() => {
    if (!route || route.coordinates.length <= 1) {
      lastFittedRouteKeyRef.current = '';
      return;
    }
    if (navigating) return;

    const firstPt = route.coordinates[0];
    const lastPt = route.coordinates[route.coordinates.length - 1];
    const routeKey = `${route.id || ''}:${firstPt[0].toFixed(4)},${firstPt[1].toFixed(4)}->${lastPt[0].toFixed(4)},${lastPt[1].toFixed(4)}:${route.coordinates.length}`;

    if (routeKey === lastFittedRouteKeyRef.current) {
      return;
    }
    lastFittedRouteKeyRef.current = routeKey;

    if (Date.now() - lastManualCenterTsRef.current < 2500) {
      return;
    }

    const bounds = L.latLngBounds(route.coordinates);
    map.fitBounds(bounds, {
      paddingTopLeft: [40, 90],
      paddingBottomRight: [40, 180],
      maxZoom: 16,
    });
  }, [route, navigating, map]);

  // Search Along Route (Route Overview Camera):
  // Zum keluar peta secara automatik (map.fitBounds) supaya keseluruhan garisan laluan semasa & pin POI kelihatan jelas
  useEffect(() => {
    if (!isSearchAlongRouteActive) {
      lastSearchFitVersionRef.current = 0;
      return;
    }
    if (
      searchAlongRouteFitVersion <= 0 ||
      searchAlongRouteFitVersion === lastSearchFitVersionRef.current
    ) {
      return;
    }
    lastSearchFitVersionRef.current = searchAlongRouteFitVersion;

    const points: [number, number][] = [];
    if (route?.coordinates && route.coordinates.length > 0) {
      points.push(...route.coordinates);
    }
    if (driverPosition) {
      points.push([driverPosition.lat, driverPosition.lon]);
    }
    for (const p of searchAlongRoutePois) {
      points.push([p.place.lat, p.place.lon]);
    }
    if (previewDetourCoordinates && previewDetourCoordinates.length > 0) {
      points.push(...previewDetourCoordinates);
    }

    if (points.length === 0) return;

    const bounds = L.latLngBounds(points);
    const runFit = () => {
      map.invalidateSize({ animate: false, pan: false });
      map.fitBounds(bounds, {
        paddingTopLeft: [48, 155],
        paddingBottomRight: [48, 200],
        maxZoom: 15,
        animate: false,
      });
    };

    runFit();
    const t = window.setTimeout(runFit, 90);
    return () => window.clearTimeout(t);
  }, [
    isSearchAlongRouteActive,
    searchAlongRouteFitVersion,
    route,
    driverPosition,
    searchAlongRoutePois,
    previewDetourCoordinates,
    map,
  ]);

  // Semasa navigasi aktif: apabila pengguna berhenti menyentuh peta (isMapTouched -> false) atau kedudukan pemandu bergerak,
  // pastikan kamera sentiasa mengekori kenderaan pada tahap zoom maksimum dan segarkan unjuran kanvas Leaflet secara berkala
  // supaya garisan laluan tidak pernah hilang walaupun selepas > 10 minit pemanduan berterusan.
  useEffect(() => {
    const pos = driverPosition || driverPositionRef.current;
    if (navigating && !isMapTouched && !isSearchAlongRouteActive && pos) {
      const center = map.getCenter();
      const driftMeters = getDistanceMeters(center.lat, center.lng, pos.lat, pos.lon);
      if (driftMeters >= 16 || map.getZoom() !== MAX_NAVIGATION_ZOOM) {
        map.setView([pos.lat, pos.lon], MAX_NAVIGATION_ZOOM, { animate: false });
      }
    }
  }, [navigating, isMapTouched, isSearchAlongRouteActive, driverPosition, route?.id, map]);

  useEffect(() => {
    if (!navigating || isSearchAlongRouteActive) return;
    const canvasHealthTimer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }
      const pos = driverPositionRef.current;
      if (!isMapTouched && pos) {
        map.invalidateSize({ animate: false, pan: false });
        map.setView([pos.lat, pos.lon], MAX_NAVIGATION_ZOOM, { animate: false });
      }
      try {
        (map as any)._renderer?._update?.();
      } catch {
        // Abaikan jika renderer sedang dikemas kini
      }
    }, 45000);
    return () => window.clearInterval(canvasHealthTimer);
  }, [navigating, isMapTouched, isSearchAlongRouteActive, map]);

  // Arahan pemusatan luar (apabila pengguna menekan Butang Lokasi Semasa / Recenter atau tamat 2s tiada sentuhan)
  useEffect(() => {
    if (!externalCenterCommand) return;

    const now = Date.now();
    lastManualCenterTsRef.current = now;
    lastViewUpdateMsRef.current = now;

    const targetLat = externalCenterCommand.lat;
    const targetLon = externalCenterCommand.lon;
    const baseNonNavZoom =
      externalCenterCommand.zoom ?? Math.max(map.getZoom(), 16);
    const targetZoom =
      navigating && !isSearchAlongRouteActive
        ? MAX_NAVIGATION_ZOOM
        : mapType === 'ofm-3d' && baseNonNavZoom >= 15
        ? Math.max(baseNonNavZoom, OFM_3D_DEFAULT_ZOOM)
        : baseNonNavZoom;

    map.stop();
    map.invalidateSize({ animate: false, pan: false });
    map.setView([targetLat, targetLon], targetZoom, {
      animate: false,
    });

    // Penyelarasan semula selepas transisi kontena/3D supaya kedudukan kekal tepat di tengah skrin tanpa sebarang glitch
    const syncTimer1 = window.setTimeout(() => {
      map.invalidateSize({ animate: false, pan: false });
      map.setView([targetLat, targetLon], targetZoom, { animate: false });
    }, 120);

    const syncTimer2 = window.setTimeout(() => {
      map.invalidateSize({ animate: false, pan: false });
      map.setView([targetLat, targetLon], targetZoom, { animate: false });
    }, 430);

    return () => {
      window.clearTimeout(syncTimer1);
      window.clearTimeout(syncTimer2);
    };
  }, [externalCenterCommand, navigating, isSearchAlongRouteActive, mapType, map]);

  // Butang Zoom In / Zoom Out manual:
  // Jalankan SEKALI SAHAJA bagi setiap klik unik (zoomDeltaCommand.ts) supaya menekan Zoom Out semasa memandu
  // TIDAK melakukan auto zoom out secara berterusan. Jika semasa navigasi, anggap sebagai sentuhan (jeda 2 saat sebelum zoom in semula).
  useEffect(() => {
    if (
      !zoomDeltaCommand ||
      zoomDeltaCommand.ts === lastProcessedZoomTsRef.current
    ) {
      return;
    }
    lastProcessedZoomTsRef.current = zoomDeltaCommand.ts;

    map.stop();
    const currentZoom = map.getZoom();
    const nextZoom =
      zoomDeltaCommand.delta > 0
        ? Math.min(MAX_NAVIGATION_ZOOM, currentZoom + 1)
        : Math.max(3, currentZoom - 1);

    if (navigatingRef.current) {
      onZoomButtonTouched?.();
      const pos = driverPositionRef.current;
      if (pos) {
        map.setView([pos.lat, pos.lon], nextZoom, { animate: false });
      } else {
        map.setZoom(nextZoom, { animate: false });
      }
    } else {
      map.setZoom(nextZoom, { animate: false });
    }
  }, [zoomDeltaCommand, map, onZoomButtonTouched]);

  const onStrictPinPointTapRef = useRef(onStrictPinPointTap);
  onStrictPinPointTapRef.current = onStrictPinPointTap;

  // Pengesan sentuhan pin-point manual bersyarat ketat apabila panel "Ke mana?" belum dibuka:
  // Membezakan sentuhan pin-point satu jari daripada pinch-in, pinch-out, drag/pan, wheel zoom & double-tap zoom.
  useEffect(() => {
    if (!enableHomePinPointTap) return;
    const container = map.getContainer();
    if (!container) return;

    let pendingTapTimer: number | null = null;
    let isTracking = false;
    let activeMode: 'touch' | 'mouse' | null = null;
    let startX = 0;
    let startY = 0;
    let startTs = 0;
    let hadMultiTouch = false;
    let hadMoved = false;
    let hadMapMoveOrZoom = false;
    let lastGestureEndTs = 0;
    let lastTouchEndTs = 0;

    const MAX_TAP_MOVE_PX = 8;
    const MAX_TAP_DURATION_MS = 420;
    const DOUBLE_TAP_GUARD_MS = 260;
    const POST_GESTURE_COOLDOWN_MS = 400;

    const cancelPendingTap = () => {
      if (pendingTapTimer !== null) {
        window.clearTimeout(pendingTapTimer);
        pendingTapTimer = null;
      }
    };

    const isInteractiveOverlayTarget = (target: EventTarget | null): boolean => {
      if (!(target instanceof Element)) return false;
      return Boolean(
        target.closest(
          '.leaflet-marker-icon, .leaflet-popup, .leaflet-control, button, a, input, [role="button"]'
        )
      );
    };

    const markMapGestureStart = () => {
      hadMapMoveOrZoom = true;
      cancelPendingTap();
    };

    const markMapGestureEnd = () => {
      lastGestureEndTs = Date.now();
      cancelPendingTap();
    };

    const scheduleStrictTap = (clientX: number, clientY: number) => {
      cancelPendingTap();
      pendingTapTimer = window.setTimeout(() => {
        pendingTapTimer = null;
        if (Date.now() - lastGestureEndTs < POST_GESTURE_COOLDOWN_MS) return;
        const rect = container.getBoundingClientRect();
        const pt = L.point(clientX - rect.left, clientY - rect.top);
        const latlng = map.containerPointToLatLng(pt);
        if (latlng && Number.isFinite(latlng.lat) && Number.isFinite(latlng.lng)) {
          onStrictPinPointTapRef.current?.(latlng.lat, latlng.lng);
        }
      }, DOUBLE_TAP_GUARD_MS);
    };

    const handleTouchStart = (e: TouchEvent) => {
      // Sebarang sentuhan lebih daripada 1 jari (pinch in / pinch out) terus dibatalkan
      if (e.touches.length > 1) {
        hadMultiTouch = true;
        isTracking = false;
        activeMode = null;
        lastGestureEndTs = Date.now();
        cancelPendingTap();
        return;
      }
      // Jika sentuhan kedua datang dalam tetingkap double-tap, batalkan pin-point (double-tap zoom)
      if (pendingTapTimer !== null) {
        cancelPendingTap();
        isTracking = false;
        activeMode = null;
        lastGestureEndTs = Date.now();
        return;
      }
      if (isInteractiveOverlayTarget(e.target)) {
        isTracking = false;
        activeMode = null;
        return;
      }
      const touch = e.touches[0];
      if (!touch) return;
      isTracking = true;
      activeMode = 'touch';
      hadMultiTouch = false;
      hadMoved = false;
      hadMapMoveOrZoom = false;
      startX = touch.clientX;
      startY = touch.clientY;
      startTs = Date.now();
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches.length > 1) {
        hadMultiTouch = true;
        hadMoved = true;
        isTracking = false;
        lastGestureEndTs = Date.now();
        cancelPendingTap();
        return;
      }
      if (!isTracking || activeMode !== 'touch') return;
      const touch = e.touches[0];
      if (!touch) return;
      const dist = Math.hypot(touch.clientX - startX, touch.clientY - startY);
      if (dist > MAX_TAP_MOVE_PX) {
        hadMoved = true;
        isTracking = false;
        cancelPendingTap();
      }
    };

    const handleTouchEnd = (e: TouchEvent) => {
      lastTouchEndTs = Date.now();
      if (e.touches.length > 0) {
        // Masih ada jari di skrin (sebahagian daripada pinch)
        hadMultiTouch = true;
        isTracking = false;
        lastGestureEndTs = Date.now();
        cancelPendingTap();
        return;
      }
      if (hadMultiTouch) {
        hadMultiTouch = false;
        isTracking = false;
        activeMode = null;
        lastGestureEndTs = Date.now();
        cancelPendingTap();
        return;
      }
      if (!isTracking || activeMode !== 'touch') {
        isTracking = false;
        activeMode = null;
        return;
      }

      const touch = e.changedTouches[0];
      const elapsed = Date.now() - startTs;
      const movedDist = touch
        ? Math.hypot(touch.clientX - startX, touch.clientY - startY)
        : MAX_TAP_MOVE_PX + 1;

      const isValidPinPointTap =
        Boolean(touch) &&
        !hadMoved &&
        !hadMapMoveOrZoom &&
        movedDist <= MAX_TAP_MOVE_PX &&
        elapsed >= 10 &&
        elapsed <= MAX_TAP_DURATION_MS &&
        Date.now() - lastGestureEndTs >= POST_GESTURE_COOLDOWN_MS;

      isTracking = false;
      activeMode = null;

      if (isValidPinPointTap && touch) {
        scheduleStrictTap(touch.clientX, touch.clientY);
      }
    };

    const handleTouchCancel = () => {
      isTracking = false;
      activeMode = null;
      hadMultiTouch = false;
      lastGestureEndTs = Date.now();
      cancelPendingTap();
    };

    const handlePointerDown = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      if (Date.now() - lastTouchEndTs < 500) return;
      if (e.button !== 0) return;
      if (pendingTapTimer !== null) {
        cancelPendingTap();
        isTracking = false;
        activeMode = null;
        lastGestureEndTs = Date.now();
        return;
      }
      if (isInteractiveOverlayTarget(e.target)) {
        isTracking = false;
        activeMode = null;
        return;
      }
      isTracking = true;
      activeMode = 'mouse';
      hadMoved = false;
      hadMapMoveOrZoom = false;
      startX = e.clientX;
      startY = e.clientY;
      startTs = Date.now();
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch' || !isTracking || activeMode !== 'mouse') {
        return;
      }
      const dist = Math.hypot(e.clientX - startX, e.clientY - startY);
      if (dist > MAX_TAP_MOVE_PX) {
        hadMoved = true;
        isTracking = false;
        cancelPendingTap();
      }
    };

    const handlePointerUp = (e: PointerEvent) => {
      if (e.pointerType === 'touch' || !isTracking || activeMode !== 'mouse') {
        return;
      }
      const elapsed = Date.now() - startTs;
      const movedDist = Math.hypot(e.clientX - startX, e.clientY - startY);
      const isValidPinPointTap =
        !hadMoved &&
        !hadMapMoveOrZoom &&
        movedDist <= MAX_TAP_MOVE_PX &&
        elapsed <= MAX_TAP_DURATION_MS &&
        Date.now() - lastGestureEndTs >= POST_GESTURE_COOLDOWN_MS;

      isTracking = false;
      activeMode = null;

      if (isValidPinPointTap) {
        scheduleStrictTap(e.clientX, e.clientY);
      }
    };

    const handleWheel = () => {
      lastGestureEndTs = Date.now();
      hadMapMoveOrZoom = true;
      cancelPendingTap();
    };

    const handleDblClick = () => {
      lastGestureEndTs = Date.now();
      cancelPendingTap();
    };

    map.on('movestart', markMapGestureStart);
    map.on('moveend', markMapGestureEnd);
    map.on('zoomstart', markMapGestureStart);
    map.on('zoomend', markMapGestureEnd);
    map.on('dragstart', markMapGestureStart);
    map.on('dragend', markMapGestureEnd);

    container.addEventListener('touchstart', handleTouchStart, { passive: true });
    container.addEventListener('touchmove', handleTouchMove, { passive: true });
    container.addEventListener('touchend', handleTouchEnd, { passive: true });
    container.addEventListener('touchcancel', handleTouchCancel, { passive: true });
    container.addEventListener('pointerdown', handlePointerDown);
    container.addEventListener('pointermove', handlePointerMove);
    container.addEventListener('pointerup', handlePointerUp);
    container.addEventListener('wheel', handleWheel, { passive: true });
    container.addEventListener('dblclick', handleDblClick);

    return () => {
      cancelPendingTap();
      map.off('movestart', markMapGestureStart);
      map.off('moveend', markMapGestureEnd);
      map.off('zoomstart', markMapGestureStart);
      map.off('zoomend', markMapGestureEnd);
      map.off('dragstart', markMapGestureStart);
      map.off('dragend', markMapGestureEnd);
      container.removeEventListener('touchstart', handleTouchStart);
      container.removeEventListener('touchmove', handleTouchMove);
      container.removeEventListener('touchend', handleTouchEnd);
      container.removeEventListener('touchcancel', handleTouchCancel);
      container.removeEventListener('pointerdown', handlePointerDown);
      container.removeEventListener('pointermove', handlePointerMove);
      container.removeEventListener('pointerup', handlePointerUp);
      container.removeEventListener('wheel', handleWheel);
      container.removeEventListener('dblclick', handleDblClick);
    };
  }, [enableHomePinPointTap, map]);

  useMapEvents({
    click(event) {
      if (enableHomePinPointTap) {
        return;
      }
      onMapClickPoint(event.latlng.lat, event.latlng.lng);
    },
    dragstart() {
      onUserDragMap();
      onMapDragStart?.();
    },
    dragend() {
      onMapDragEnd?.();
    },
  });

  return null;
}

interface MapViewProps {
  start: Place | null;
  waypoint: Place | null;
  destination: Place | null;
  route: RouteData | null;
  alternativeRoutes?: RouteData[];
  selectedRouteIndex?: number;
  onSelectAlternativeRoute?: (index: number) => void;
  gps: GpsPosition | null;
  navigating: boolean;
  navMapViewMode?: NavMapViewMode;
  stepIndex: number;
  isFollowingGps: boolean;
  onUserDragMap: () => void;
  onRecenterMap?: () => void;
  onMapClickPoint: (lat: number, lon: number) => void;
  enableHomePinPointTap?: boolean;
  onStrictPinPointTap?: (lat: number, lon: number) => void;
  mapPickMode: MapPickMode;
  reports: LocalReport[];
  settings: DerapSettings;
  externalCenterCommand: {
    lat: number;
    lon: number;
    zoom?: number;
    ts: number;
  } | null;
  zoomDeltaCommand: { delta: number; ts: number } | null;
  batterySaverActive?: boolean;
  routeWeatherWarnings?: RouteWeatherWarning[];
  isAutoLandscape?: boolean;
  searchAlongRoutePois?: SearchAlongRoutePoi[];
  isSearchAlongRouteActive?: boolean;
  searchAlongRouteFitVersion?: number;
  selectedPreviewStopPoi?: SearchAlongRoutePoi | null;
  previewDetourCoordinates?: [number, number][] | null;
  onSelectSearchAlongRoutePoi?: (poi: SearchAlongRoutePoi) => void;
  isOfflineModeActive?: boolean;
  mapPois?: MapPoiPin[];
  onSelectMapPoi?: (place: Place) => void;
  isNightMode?: boolean;
}

export function MapView({
  start,
  waypoint,
  destination,
  route,
  alternativeRoutes = [],
  selectedRouteIndex = 0,
  onSelectAlternativeRoute,
  gps,
  navigating,
  navMapViewMode = 'perspective-3d',
  stepIndex,
  isFollowingGps,
  onUserDragMap,
  onRecenterMap,
  onMapClickPoint,
  enableHomePinPointTap = false,
  onStrictPinPointTap,
  reports,
  settings,
  externalCenterCommand,
  zoomDeltaCommand,
  batterySaverActive = false,
  routeWeatherWarnings = [],
  isAutoLandscape = false,
  searchAlongRoutePois = [],
  isSearchAlongRouteActive = false,
  searchAlongRouteFitVersion = 0,
  selectedPreviewStopPoi = null,
  previewDetourCoordinates = null,
  onSelectSearchAlongRoutePoi,
  isOfflineModeActive = false,
  mapPois = [],
  onSelectMapPoi,
  isNightMode,
}: MapViewProps) {
  const activeStep = route?.steps?.[stepIndex] || null;

  const isOfm3DMap = settings.mapType === 'ofm-3d';
  const [isOfm3DPitchedRouteReady, setIsOfm3DPitchedRouteReady] =
    useState(false);

  // Rujukan instans MapLibre GL & Leaflet khusus untuk penyegerakan unjuran peta "3D" (HANYA untuk ofm-3d)
  const ofm3DGlMapRef = useRef<any>(null);
  const ofm3DLeafletMapRef = useRef<L.Map | null>(null);
  const ofm3DMarkerSyncRef = useRef<(() => void) | null>(null);

  const handleOfm3DGlMapReady = useCallback(
    (glMap: any, leafletMap: L.Map | null) => {
      ofm3DGlMapRef.current = glMap;
      ofm3DLeafletMapRef.current = leafletMap;
    },
    []
  );

  const handleOfm3DGlViewSync = useCallback(() => {
    ofm3DMarkerSyncRef.current?.();
  }, []);

  const register3DMarkerSync = useCallback(
    (syncFn: (() => void) | null) => {
      ofm3DMarkerSyncRef.current = syncFn;
    },
    []
  );

  const project3DLatLng = useCallback(
    (lat: number, lon: number): [number, number] | null => {
      const glMap = ofm3DGlMapRef.current;
      const leafletMap = ofm3DLeafletMapRef.current;
      if (!isOfm3DMap || !glMap || !leafletMap) return null;
      try {
        const pitch =
          typeof glMap.getPitch === 'function' ? glMap.getPitch() : 0;
        if (pitch <= 0.5 || typeof glMap.project !== 'function') {
          return null;
        }
        const pt = glMap.project([lon, lat]);
        // leaflet-maplibre-gl meletakkan kanvas MapLibre berpusat dengan padding 0.1 di setiap sisi.
        // Gunakan pengiraan geometri langsung tanpa getBoundingClientRect() untuk mengelakkan layout reflow.
        const mapSize = leafletMap.getSize();
        const padOffsetX = mapSize.x * 0.1;
        const padOffsetY = mapSize.y * 0.1;
        const containerPt = L.point(pt.x - padOffsetX, pt.y - padOffsetY);

        const projected = leafletMap.containerPointToLatLng(containerPt);
        if (
          projected &&
          Number.isFinite(projected.lat) &&
          Number.isFinite(projected.lng)
        ) {
          return [projected.lat, projected.lng];
        }
      } catch {
        // Abaikan jika glMap belum bersedia
      }
      return null;
    },
    [isOfm3DMap]
  );

  // Kedudukan pemandu semasa (GPS langsung, atau titik mula/laluan jika GPS sedang dikemas kini)
  const rawDriverPosition = useMemo(() => {
    if (gps) {
      return { lat: gps.lat, lon: gps.lon };
    }
    if (navigating && start) {
      return { lat: start.lat, lon: start.lon };
    }
    if (navigating && route && route.coordinates.length > 0) {
      return {
        lat: route.coordinates[0][0],
        lon: route.coordinates[0][1],
      };
    }
    return null;
  }, [gps, navigating, start, route]);

  // Untuk peta "3D" (OpenFreeMap), selaraskan (snap) koordinat GPS ke titik terdekat pada garisan laluan hijau aktif
  // semasa navigasi supaya ikon penanda sentiasa tepat di atas garisan laluan & jalan raya.
  // Peta lain kekal menggunakan koordinat asal tanpa sebarang perubahan.
  const ofm3DSnapMatch = useMemo(() => {
    if (
      !isOfm3DMap ||
      !navigating ||
      !rawDriverPosition ||
      !route?.coordinates ||
      route.coordinates.length < 2
    ) {
      return null;
    }
    return snapCoordinateToRoute(
      rawDriverPosition.lat,
      rawDriverPosition.lon,
      route.coordinates,
      45
    );
  }, [isOfm3DMap, navigating, rawDriverPosition, route]);

  const driverPosition = useMemo(() => {
    if (isOfm3DMap && ofm3DSnapMatch?.snapped) {
      return { lat: ofm3DSnapMatch.lat, lon: ofm3DSnapMatch.lon };
    }
    return rawDriverPosition;
  }, [isOfm3DMap, ofm3DSnapMatch, rawDriverPosition]);

  // Simpan kedudukan GPS terdahulu untuk mengira bearing pergerakan masa nyata walaupun peranti tidak menghantar coords.heading
  const prevDriverPosRef = useRef<{
    lat: number;
    lon: number;
    bearing: number;
  } | null>(null);

  // Mod Penjimat Suhu Automatik (Page Visibility):
  // Jika skrin telefon dimatikan atau aplikasi berada di latar belakang, hentikan sementara lukisan semula peta & animasi UI
  const [isPageVisible, setIsPageVisible] = useState<boolean>(() =>
    typeof document !== 'undefined' ? document.visibilityState === 'visible' : true
  );

  useEffect(() => {
    const handleVisibility = () => {
      setIsPageVisible(document.visibilityState === 'visible');
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  // Kira sudut arah hadapan (bearing/heading) secara masa nyata mengikut arah pergerakan GPS pengguna
  // Abaikan pergerakan GPS kecil (< 3.5 meter) supaya kompas tidak bergoyang akibat noise GPS
  const targetBearingDeg = useMemo(() => {
    // Untuk peta "3D" (North-Up): arah ikon kenderaan mengikut arah garisan laluan hijau apabila berada di atas laluan
    if (isOfm3DMap && navigating && ofm3DSnapMatch?.snapped) {
      const hasMovingHeading =
        gps?.heading !== null &&
        gps?.heading !== undefined &&
        Number.isFinite(gps.heading) &&
        gps?.speedKmh !== null &&
        gps?.speedKmh !== undefined &&
        gps.speedKmh >= 3;
      if (hasMovingHeading) {
        const normalizedHeading = ((gps!.heading! % 360) + 360) % 360;
        const deltaFromRoute =
          ((((normalizedHeading - ofm3DSnapMatch.bearingDeg) % 360) + 540) %
            360) -
          180;
        return ofm3DSnapMatch.distanceMeters <= 20 || Math.abs(deltaFromRoute) <= 65
          ? ofm3DSnapMatch.bearingDeg
          : normalizedHeading;
      }
      return ofm3DSnapMatch.bearingDeg;
    }

    if (!driverPosition) {
      return gps?.heading ?? 0;
    }

    let computedBearing: number | null = null;
    if (
      gps?.heading !== null &&
      gps?.heading !== undefined &&
      Number.isFinite(gps.heading)
    ) {
      computedBearing = ((gps.heading % 360) + 360) % 360;
    } else if (prevDriverPosRef.current) {
      const movedDist = getDistanceMeters(
        prevDriverPosRef.current.lat,
        prevDriverPosRef.current.lon,
        driverPosition.lat,
        driverPosition.lon
      );
      if (movedDist >= 3.5) {
        computedBearing = calculateBearing(
          prevDriverPosRef.current.lat,
          prevDriverPosRef.current.lon,
          driverPosition.lat,
          driverPosition.lon
        );
      }
    }

    if (computedBearing === null && navigating) {
      computedBearing = computeHeadTowardsBearing(
        driverPosition.lat,
        driverPosition.lon,
        route,
        gps?.heading ?? null,
        gps?.speedKmh ?? null,
        stepIndex
      );
    }

    const finalBearing =
      computedBearing ?? prevDriverPosRef.current?.bearing ?? 0;

    if (
      !prevDriverPosRef.current ||
      getDistanceMeters(
        prevDriverPosRef.current.lat,
        prevDriverPosRef.current.lon,
        driverPosition.lat,
        driverPosition.lon
      ) >= 3.5
    ) {
      prevDriverPosRef.current = {
        lat: driverPosition.lat,
        lon: driverPosition.lon,
        bearing: finalBearing,
      };
    }

    return finalBearing;
  }, [
    isOfm3DMap,
    ofm3DSnapMatch,
    navigating,
    driverPosition,
    route,
    gps?.heading,
    gps?.speedKmh,
    stepIndex,
  ]);

  // Pastikan putaran peta & 3D Vehicle Marker sentiasa mengambil laluan sudut terpendek
  // dan HANYA kemas kini sudut putaran jika perubahan darjah melebihi 5° untuk menjimatkan GPU
  const unwrappedBearingRef = useRef<number>(0);
  const smoothBearingDeg = useMemo(() => {
    if (!navigating) {
      unwrappedBearingRef.current = 0;
      return 0;
    }
    const prev = unwrappedBearingRef.current;
    const diff = ((((targetBearingDeg - prev) % 360) + 540) % 360) - 180;
    if (Math.abs(diff) <= 5) {
      return prev;
    }
    const next = prev + diff;
    unwrappedBearingRef.current = next;
    return next;
  }, [navigating, targetBearingDeg]);

  // Untuk peta "3D" (OpenFreeMap), kunci orientasi peta sentiasa Utara di atas (North-Up / bearing 0°)
  // dan elakkan putaran CSS rotateZ/rotateX pada pentas luar supaya bangunan 3D WebGL tidak condong melintang.
  // Semua peta lain kekal menggunakan tingkah laku Head-Towards sedia ada tanpa sebarang perubahan.
  const mapStageRotationDeg =
    navigating && !isSearchAlongRouteActive && !isOfm3DMap
      ? -smoothBearingDeg
      : 0;
  const counterMarkerRotationDeg =
    navigating && !isSearchAlongRouteActive && !isOfm3DMap
      ? smoothBearingDeg
      : 0;

  // Geometri Laluan Progresif Semasa Navigasi (displayRoute):
  // - Memangkas koordinat yang sudah jauh ditinggalkan di belakang pemandu (> ~150m di belakang)
  //   supaya selepas > 10 minit memandu pada Zoom 19, kanvas Leaflet / WebGL tidak mengalami limpahan piksel (>30,000px)
  //   dan garisan laluan destinasi sentiasa kelihatan jelas bermula tepat dari kenderaan pemandu hingga ke destinasi.
  // - Menambah titik interpolasi setiap ~45m pada segmen lurus panjang di hadapan pemandu supaya pada Zoom 19,
  //   sentiasa ada bucu garisan di dalam viewport skrin tanpa dipotong oleh clipping kanvas.
  const progressQuantizedLat =
    navigating && driverPosition ? Math.round(driverPosition.lat * 7500) : 0;
  const progressQuantizedLon =
    navigating && driverPosition ? Math.round(driverPosition.lon * 7500) : 0;

  const displayRoute = useMemo<RouteData | null>(() => {
    if (!route || !route.coordinates || route.coordinates.length < 2) {
      return route;
    }
    if (!navigating || !driverPosition || isSearchAlongRouteActive) {
      return route;
    }

    const coords = route.coordinates;
    const dLat = driverPosition.lat;
    const dLon = driverPosition.lon;
    const cosLat = Math.max(0.2, Math.cos((dLat * Math.PI) / 180));

    let bestSegIdx = 0;
    let bestDistSq = Infinity;
    let bestProjLat = coords[0][0];
    let bestProjLon = coords[0][1];

    for (let i = 0; i < coords.length - 1; i++) {
      const [lat1, lon1] = coords[i];
      const [lat2, lon2] = coords[i + 1];
      const x1 = (lon1 - dLon) * cosLat;
      const y1 = lat1 - dLat;
      const x2 = (lon2 - dLon) * cosLat;
      const y2 = lat2 - dLat;
      const dx = x2 - x1;
      const dy = y2 - y1;
      const lenSq = dx * dx + dy * dy;
      let t = 0;
      if (lenSq > 1e-12) {
        t = Math.max(0, Math.min(1, -(x1 * dx + y1 * dy) / lenSq));
      }
      const projX = x1 + t * dx;
      const projY = y1 + t * dy;
      const distSq = projX * projX + projY * projY;
      if (distSq < bestDistSq) {
        bestDistSq = distSq;
        bestSegIdx = i;
        bestProjLat = lat1 + t * (lat2 - lat1);
        bestProjLon = lon1 + t * (lon2 - lon1);
      }
    }

    const minDistMeters = Math.sqrt(bestDistSq) * 111320;
    // Kekalkan sehingga 3 bucu di belakang pemandu (~60-120m) untuk kesinambungan visual di bawah ikon kereta
    const keepBehindIdx = Math.max(0, bestSegIdx - 3);
    const progressiveCoords: [number, number][] = [];

    for (let i = keepBehindIdx; i <= bestSegIdx; i++) {
      progressiveCoords.push(coords[i]);
    }

    // Masukkan titik unjuran semasa pemandu supaya garisan laluan sentiasa berpaut tepat pada lokasi pemandu
    if (minDistMeters <= 120) {
      progressiveCoords.push([bestProjLat, bestProjLon]);
      if (minDistMeters >= 10) {
        // Jika GPS pemandu sedikit tersasar dari garis tengah jalan, sambungkan dari posisi kenderaan ke laluan
        progressiveCoords.push([dLat, dLon], [bestProjLat, bestProjLon]);
      }
    } else {
      // Jika pemandu berada agak jauh dari garisan sementara menunggu auto-reroute, lukis garisan panduan dari kenderaan ke titik terdekat laluan
      progressiveCoords.push([dLat, dLon], [bestProjLat, bestProjLon]);
    }

    // Padatkan (densify) 24 segmen pertama di hadapan pemandu supaya segmen lurus lebuh raya (> 50m)
    // sentiasa mempunyai bucu di dalam skrin Zoom 19 dan tidak pernah hilang akibat clipping kanvas
    const densifyLimitIdx = Math.min(coords.length - 1, bestSegIdx + 25);
    let prevPt: [number, number] = [bestProjLat, bestProjLon];

    for (let i = bestSegIdx + 1; i < coords.length; i++) {
      const nextPt = coords[i];
      if (i <= densifyLimitIdx) {
        const segMeters = getDistanceMeters(
          prevPt[0],
          prevPt[1],
          nextPt[0],
          nextPt[1]
        );
        if (segMeters > 50) {
          const stepsCount = Math.min(20, Math.ceil(segMeters / 45));
          for (let s = 1; s < stepsCount; s++) {
            const frac = s / stepsCount;
            progressiveCoords.push([
              prevPt[0] + frac * (nextPt[0] - prevPt[0]),
              prevPt[1] + frac * (nextPt[1] - prevPt[1]),
            ]);
          }
        }
      }
      progressiveCoords.push(nextPt);
      prevPt = nextPt;
    }

    if (progressiveCoords.length < 2) {
      return route;
    }

    return {
      ...route,
      coordinates: progressiveCoords,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    route,
    navigating,
    isSearchAlongRouteActive,
    progressQuantizedLat,
    progressQuantizedLon,
  ]);

  // Memoize ikon penanda statik supaya tidak membina semula elemen DOM L.divIcon pada setiap senggatan GPS 1.5s
  const startMarkerIcon = useMemo(
    () => createStartMarkerIcon(counterMarkerRotationDeg),
    [counterMarkerRotationDeg]
  );
  const waypointMarkerIcon = useMemo(
    () => createWaypointMarkerIcon(counterMarkerRotationDeg),
    [counterMarkerRotationDeg]
  );
  const destinationMarkerIcon = useMemo(
    () => createDestinationMarkerIcon(counterMarkerRotationDeg),
    [counterMarkerRotationDeg]
  );
  const memoizedPoiMarkers = useMemo(() => {
    const filtered =
      navigating && driverPosition
        ? mapPois
            .filter(
              (item) =>
                getDistanceMeters(
                  driverPosition.lat,
                  driverPosition.lon,
                  item.place.lat,
                  item.place.lon
                ) <= 6500
            )
            .slice(0, 16)
        : mapPois;
    return filtered.map((item, idx) => ({
      item,
      idx,
      icon: createMapPoiMarkerIcon(
        item.place,
        item.categoryId,
        counterMarkerRotationDeg,
        true
      ),
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    mapPois,
    navigating,
    counterMarkerRotationDeg,
    progressQuantizedLat,
    progressQuantizedLon,
  ]);

  // Versi data peta aktif (mengikut minggu/bulan semasa YYYY-MM-WW atau penyelarasan manual Nov 2026)
  const [mapDataVersion, setMapDataVersion] = useState<string>(() =>
    getActiveMapDataVersion()
  );
  const tileLayerRef = useRef<L.TileLayer | null>(null);

  useEffect(() => {
    const handleSyncRefresh = (ev: Event) => {
      const customEv = ev as CustomEvent<{ version?: string }>;
      const nextVer =
        customEv.detail?.version || getActiveMapDataVersion() || MAP_DATA_VERSION;
      setMapDataVersion(nextVer);
      try {
        tileLayerRef.current?.redraw();
      } catch {
        // Abaikan jika TileLayer sedang dimuat semula
      }
    };
    window.addEventListener('derap:map-sync-refresh', handleSyncRefresh);
    return () => {
      window.removeEventListener('derap:map-sync-refresh', handleSyncRefresh);
    };
  }, []);

  // Pilih URL Jubin Peta mengikut tetapan Jenis Peta dengan parameter Cache-Busting pintar (?v=${MAP_DATA_VERSION})
  const tileTypeSlug =
    settings.mapType === 'positron' ||
    settings.mapType === 'transport' ||
    settings.mapType === 'ofm-3d'
      ? 'standard'
      : settings.mapType;
  const activeVerParam = encodeURIComponent(mapDataVersion || MAP_DATA_VERSION);
  let tileUrl = `/api/tiles/${tileTypeSlug}/{z}/{x}/{y}.png?v=${activeVerParam}`;
  let attributionLabel = '© OpenStreetMap contributors';

  if (settings.mapType === 'satellite') {
    tileUrl = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}?v=${activeVerParam}`;
    attributionLabel = '© OpenStreetMap contributors · Esri World Imagery';
  } else if (settings.mapType === 'topo') {
    // Peta Topografi mestilah daripada sumber OSM Maps (OpenTopoMap / OpenStreetMap)
    tileUrl = `/api/tiles/topo/{z}/{x}/{y}.png?v=${activeVerParam}`;
    attributionLabel = '© OpenStreetMap contributors · OpenTopoMap';
  } else if (settings.mapType === 'positron') {
    attributionLabel = '© MapTiler · © OpenStreetMap contributors';
  } else if (settings.mapType === 'ofm-3d') {
    attributionLabel = '© OpenFreeMap · © OpenStreetMap contributors';
  }

  const currentSpeedKmh =
    gps?.speedKmh !== null && gps?.speedKmh !== undefined
      ? Math.round(gps.speedKmh)
      : 0;

  const currentHour = new Date().getHours();
  const isEffectiveNightMode =
    typeof isNightMode === 'boolean'
      ? isNightMode
      : settings.themeMode === 'night' ||
        (settings.themeMode === 'auto' && (currentHour >= 19 || currentHour < 7));

  // Kekalkan warna asal lalai (default) pada lapisan jubin peta tanpa sebarang penapis kelabu / grayscale
  const displayFilterClass = '';

  // Mod Perspective View (Head-Towards) semasa navigasi:
  // - Menyokong 3 pilihan mod dari pop-up Speedometer:
  //   1) 'perspective-2d': Perspective View 2D Head-Towards (2D)
  //   2) 'perspective-3d': Perspective View 3D Head-Towards (3D)
  //   3) 'normal-2d': 2D Head-Towards (Normal)
  // - Apabila peta disentuh oleh pemandu dalam mod perspective, peta bertukar serta-merta kepada 2D Head-Towards
  //   dan kembali semula selepas 3 saat (3000ms) tiada sentuhan.
  // Semasa navigasi aktif:
  // - Sentiasa maksimumkan zoom in (zoom 19) kecuali layer peta disentuh / di-zoom manual.
  // - Jika tidak disentuh selama 2 saat (2000ms), terus zoom in semula ke maksimum secara automatik!
  const [isTouched2DMode, setIsTouched2DMode] = useState(false);
  const isPointerDownRef = useRef(false);
  const revertPerspectiveTimerRef = useRef<number | null>(null);
  const isSearchAlongRouteActiveRef = useRef(isSearchAlongRouteActive);
  isSearchAlongRouteActiveRef.current = isSearchAlongRouteActive;

  const clearPerspectiveTimer = useCallback(() => {
    if (revertPerspectiveTimerRef.current !== null) {
      window.clearTimeout(revertPerspectiveTimerRef.current);
      revertPerspectiveTimerRef.current = null;
    }
  }, []);

  const scheduleReturnToPerspective = useCallback(() => {
    clearPerspectiveTimer();
    if (isSearchAlongRouteActiveRef.current) {
      return;
    }
    revertPerspectiveTimerRef.current = window.setTimeout(() => {
      if (isSearchAlongRouteActiveRef.current) return;
      // Pastikan isPointerDownRef sentiasa dilepaskan selepas tamat tempoh supaya kamera tidak pernah membeku
      isPointerDownRef.current = false;
      setIsTouched2DMode(false);
      onRecenterMap?.();
    }, 2000);
  }, [clearPerspectiveTimer, onRecenterMap]);

  const handleMapDragStart = useCallback(() => {
    if (!navigating) return;
    isPointerDownRef.current = true;
    setIsTouched2DMode(true);
    scheduleReturnToPerspective();
  }, [navigating, scheduleReturnToPerspective]);

  const handleMapDragEnd = useCallback(() => {
    if (!navigating) return;
    isPointerDownRef.current = false;
    scheduleReturnToPerspective();
  }, [navigating, scheduleReturnToPerspective]);

  const handleDriverWheel = useCallback(() => {
    onUserDragMap();
    if (!navigating) return;
    setIsTouched2DMode(true);
    scheduleReturnToPerspective();
  }, [navigating, onUserDragMap, scheduleReturnToPerspective]);

  const handleZoomButtonTouched = useCallback(() => {
    if (!navigating) return;
    isPointerDownRef.current = false;
    setIsTouched2DMode(true);
    scheduleReturnToPerspective();
  }, [navigating, scheduleReturnToPerspective]);

  // Reset kepada mod pilihan apabila navigasi bermula/berhenti atau apabila mod paparan ditukar
  useEffect(() => {
    if (!navigating) {
      clearPerspectiveTimer();
      isPointerDownRef.current = false;
      setIsTouched2DMode(false);
    } else {
      isPointerDownRef.current = false;
      setIsTouched2DMode(false);
    }
    return () => clearPerspectiveTimer();
  }, [navigating, navMapViewMode, clearPerspectiveTimer]);

  useEffect(() => {
    if (externalCenterCommand) {
      clearPerspectiveTimer();
      isPointerDownRef.current = false;
      setIsTouched2DMode(false);
    }
  }, [externalCenterCommand, clearPerspectiveTimer]);

  // Kira sudut kecondongan & skala mengikut mod paparan peta semasa navigasi:
  // - 'normal-2d' atau semasa disentuh pemandu: 0° (2D Head-Towards Normal)
  // - 'perspective-2d': 26° (Perspective View 2D Head-Towards)
  // - 'perspective-3d': 38° (Perspective View 3D Head-Towards — dioptimumkan untuk mengelakkan beban GPU/haba berlebihan)
  let mapTiltDeg = 0;
  let mapPerspectiveScale = 1;
  if (navigating && !isTouched2DMode && !isSearchAlongRouteActive) {
    if (navMapViewMode === 'perspective-3d') {
      mapTiltDeg = 38;
      mapPerspectiveScale = 1.12;
    } else if (navMapViewMode === 'perspective-2d') {
      mapTiltDeg = 26;
      mapPerspectiveScale = 1.06;
    } else {
      mapTiltDeg = 0;
      mapPerspectiveScale = 1;
    }
  }

  const is3DMapStageActive =
    !isSearchAlongRouteActive && navigating && !isOfm3DMap;

  const tileLayerClassName = 'derap-tile-standard';

  return (
    <div
      onWheel={handleDriverWheel}
      className={`relative w-full h-full overflow-hidden select-none transition-all duration-300 ${displayFilterClass}`}
    >
      {/* Widget Speedometer Semasa Lihat Peta (Jika diaktifkan dalam App Display & belum dalam mod navigasi penuh) */}
      {!navigating && settings.showSpeedometerOnMap && (
        <div className="absolute bottom-8 left-4 z-20 pointer-events-none hidden sm:block">
          <Speedometer speedKmh={currentSpeedKmh} />
        </div>
      )}

      {/* Keyframe Berkelip Untuk Ikon Amaran Cuaca Laluan (10 Minit) & Gaya Jubin Peta Asal Lalai (Tanpa Penapis Kelabu / Grayscale) */}
      <style>{`
        @keyframes derapWeatherBlink {
          0%, 100% { opacity: 1; transform: scale(1); }
          50% { opacity: 0.25; transform: scale(0.92); }
        }
        .derap-weather-blink {
          animation: ${isPageVisible ? 'derapWeatherBlink 1.8s ease-in-out infinite' : 'none'};
        }
        .leaflet-gl-layer {
          position: absolute !important;
          left: 0;
          top: 0;
          z-index: 5 !important;
          pointer-events: none;
        }
        .derap-tile-grab img.leaflet-tile,
        .derap-tile-ofm-fiord img.leaflet-tile,
        .derap-tile-ofm-3d img.leaflet-tile,
        .derap-tile-ofm-bright img.leaflet-tile,
        .derap-tile-positron img.leaflet-tile,
        .derap-tile-standard img.leaflet-tile {
          filter: none !important;
        }
      `}</style>

      {/* Pentas Peta Boleh Putar & Perspective View (Head-Towards / Peta 3D):
          - Saiz kontena dioptimumkan kepada 130vmax/136vmax (mengurangkan >50% beban piksel WebGL/Canvas & muat turun jubin berbanding 185vmax/196vmax)
            supaya peranti kekal sejuk walaupun digunakan melebihi 10 minit hingga berjam-jam. */}
      <div
        className={
          is3DMapStageActive
            ? navigating && isAutoLandscape
              ? 'absolute left-[66.6667%] top-1/2 w-[136vmax] h-[136vmax]'
              : 'absolute left-1/2 top-1/2 w-[130vmax] h-[130vmax]'
            : 'relative w-full h-full'
        }
        style={
          is3DMapStageActive
            ? {
                transform: `translate3d(-50%, -50%, 0) perspective(900px) rotate3d(1, 0, 0, ${mapTiltDeg}deg) scale(${mapPerspectiveScale}) rotate3d(0, 0, 1, ${mapStageRotationDeg}deg)`,
                transformOrigin: 'center center',
                transition:
                  !isPageVisible || batterySaverActive || currentSpeedKmh >= 40
                    ? 'none'
                    : 'transform 220ms ease-out',
              }
            : undefined
        }
      >
        <MapContainer
          center={DEFAULT_MALAYSIA_CENTER}
          zoom={12}
          preferCanvas={true}
          fadeAnimation={false}
          markerZoomAnimation={false}
          zoomControl={false}
          attributionControl={false}
          className="w-full h-full"
        >
          <TileLayer
            ref={tileLayerRef}
            key={`derap-tiles-osm-${settings.mapType}-${mapDataVersion}`}
            className={tileLayerClassName}
            zIndex={1}
            attribution={attributionLabel}
            url={tileUrl}
            maxZoom={19}
            eventHandlers={{
              tileerror(err: any) {
                const tileEl = err?.tile as HTMLImageElement | undefined;
                const coords = err?.coords as { x: number; y: number; z: number } | undefined;
                if (
                  tileEl &&
                  coords &&
                  !tileEl.dataset.fallbackApplied
                ) {
                  tileEl.dataset.fallbackApplied = '1';
                  const offlineNow =
                    isOfflineModeActive ||
                    (typeof navigator !== 'undefined' && !navigator.onLine);

                  if (offlineNow) {
                    const applyOfflineFallbackGrid = () => {
                      tileEl.src = getOfflineFallbackTileDataUrl(
                        coords.z,
                        isEffectiveNightMode || settings.mapType === 'ofm-fiord'
                      );
                    };

                    if (typeof window !== 'undefined' && 'caches' in window) {
                      window.caches
                        .open('derap-offline-tiles-v1')
                        .then(async (cache) => {
                          const candidateUrls = [
                            `/api/tiles/${tileTypeSlug}/${coords.z}/${coords.x}/${coords.y}.png`,
                            `/api/tiles/standard/${coords.z}/${coords.x}/${coords.y}.png`,
                          ];
                          for (const cUrl of candidateUrls) {
                            const match = await cache.match(cUrl, {
                              ignoreSearch: true,
                            });
                            if (match) {
                              const blob = await match.blob();
                              const objUrl = URL.createObjectURL(blob);
                              tileEl.onload = () => URL.revokeObjectURL(objUrl);
                              tileEl.src = objUrl;
                              return;
                            }
                          }
                          applyOfflineFallbackGrid();
                        })
                        .catch(applyOfflineFallbackGrid);
                    } else {
                      applyOfflineFallbackGrid();
                    }
                    return;
                  }

                  tileEl.src =
                    settings.mapType === 'satellite'
                      ? `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${coords.z}/${coords.y}/${coords.x}?v=${activeVerParam}`
                      : `https://tile.openstreetmap.org/${coords.z}/${coords.y}/${coords.x}.png?v=${activeVerParam}`;
                }
              },
            }}
          />

          <MapTilerPositronLayer
            enabled={settings.mapType === 'positron'}
            isOfflineModeActive={isOfflineModeActive}
            navigating={navigating}
            is3DMapStageActive={is3DMapStageActive}
            isAutoLandscape={isAutoLandscape}
          />

          <OpenFreeMapVectorLayer
            mapType={settings.mapType}
            mapDataVersion={mapDataVersion}
            isOfflineModeActive={isOfflineModeActive}
            navigating={navigating}
            is3DMapStageActive={is3DMapStageActive}
            isAutoLandscape={isAutoLandscape}
            driverPosition={driverPosition}
            isFollowingGps={isFollowingGps}
            route={displayRoute}
            showTrafficOverlay={settings.showTrafficOverlay}
            osmandTrafficOverlay={settings.osmandTrafficOverlay}
            smoothBearingDeg={smoothBearingDeg}
            isMapTouched={isTouched2DMode || isSearchAlongRouteActive}
            on3DPitchedRouteReadyChange={setIsOfm3DPitchedRouteReady}
            onGlMapReady={handleOfm3DGlMapReady}
            onGlViewSync={handleOfm3DGlViewSync}
          />

          <MapController
            route={displayRoute}
            driverPosition={driverPosition}
            navigating={navigating}
            isFollowingGps={isFollowingGps}
            headTowardsBearingDeg={smoothBearingDeg}
            onUserDragMap={onUserDragMap}
            onMapDragStart={handleMapDragStart}
            onMapDragEnd={handleMapDragEnd}
            onMapClickPoint={onMapClickPoint}
            enableHomePinPointTap={enableHomePinPointTap}
            onStrictPinPointTap={onStrictPinPointTap}
            externalCenterCommand={externalCenterCommand}
            zoomDeltaCommand={zoomDeltaCommand}
            batterySaverActive={batterySaverActive}
            isMapTouched={isTouched2DMode || isSearchAlongRouteActive}
            onZoomButtonTouched={handleZoomButtonTouched}
            isAutoLandscape={isAutoLandscape}
            isSearchAlongRouteActive={isSearchAlongRouteActive}
            searchAlongRoutePois={searchAlongRoutePois}
            searchAlongRouteFitVersion={searchAlongRouteFitVersion}
            previewDetourCoordinates={previewDetourCoordinates}
            mapType={settings.mapType}
          />

          {/* Garisan Jalan Alternatif (Tidak Aktif) —
              Jika jarak keseluruhan perjalanan < 15 km dan masih pada pilihan default (selectedRouteIndex === 0),
              tunjukkan dahulu Laluan Asal sahaja secara default pada peta (pengguna boleh memilih Jalan Lain secara manual). */}
          {!navigating &&
            !(
              (alternativeRoutes[0]?.distance ?? route?.distance ?? 0) <
                15_000 && selectedRouteIndex === 0
            ) &&
            alternativeRoutes.map((alt, idx) => {
              if (idx === selectedRouteIndex || alt.coordinates.length < 2) {
                return null;
              }
              return (
                <Polyline
                  key={alt.id || `alt-poly-${idx}`}
                  positions={alt.coordinates}
                  eventHandlers={{
                    click(e) {
                      L.DomEvent.stopPropagation(e);
                      onSelectAlternativeRoute?.(idx);
                    },
                  }}
                  pathOptions={{
                    color:
                      settings.osmandTrafficOverlay &&
                      alt.congestionLevel === 'sesak'
                        ? '#ef4444'
                        : '#64748b',
                    weight: 7,
                    opacity: 0.7,
                    dashArray: '8 8',
                    lineCap: 'round',
                    lineJoin: 'round',
                  }}
                />
              );
            })}

          {/* Garisan Laluan OSRM + Peta Trafik "OsmAnd Overlay" (Hijau/Kuning/Merah) —
              Menggunakan displayRoute yang dipangkas secara progresif dari kedudukan semasa pemandu
              supaya garisan laluan kekal 100% jelas pada Zoom 19 walaupun selepas > 10 minit pemanduan */}
          {displayRoute && displayRoute.coordinates.length > 1 && (
            <>
              {!(isOfm3DMap && isOfm3DPitchedRouteReady) && (
                <>
                  {(settings.showTrafficOverlay || settings.osmandTrafficOverlay) && (
                    <Polyline
                      positions={displayRoute.coordinates}
                      pathOptions={{
                        color: '#10b981',
                        weight: 14,
                        opacity: 0.32,
                        lineCap: 'round',
                        lineJoin: 'round',
                      }}
                    />
                  )}
                  <Polyline
                    positions={displayRoute.coordinates}
                    pathOptions={{
                      color: '#0f172a',
                      weight: 10,
                      opacity: 0.45,
                      lineCap: 'round',
                      lineJoin: 'round',
                    }}
                  />
                  <Polyline
                    positions={displayRoute.coordinates}
                    pathOptions={{
                      color: navigating ? '#10b981' : '#2563eb',
                      weight: 6,
                      opacity: 0.95,
                      lineCap: 'round',
                      lineJoin: 'round',
                    }}
                  />
                </>
              )}

              {/* Segmen Kesesakan Lalu Lintas Masa Sebenar "OsmAnd Overlay" (Hanya segmen tidak lancar bagi menjimatkan lukisan kanvas) */}
              {settings.osmandTrafficOverlay &&
                displayRoute.trafficSegments &&
                displayRoute.trafficSegments
                  .filter((seg) => !navigating || seg.level !== 'lancar')
                  .map((seg) => {
                    const segColor =
                      seg.level === 'sesak'
                        ? '#dc2626'
                        : seg.level === 'sederhana'
                        ? '#f59e0b'
                        : '#16a34a';
                    const midPt =
                      seg.coordinates[Math.floor(seg.coordinates.length / 2)];
                    return (
                      <span key={seg.id}>
                        {!(isOfm3DMap && isOfm3DPitchedRouteReady) && (
                          <Polyline
                            positions={seg.coordinates}
                            pathOptions={{
                              color: segColor,
                              weight: seg.level === 'lancar' ? 6 : 8,
                              opacity: 0.95,
                              lineCap: 'round',
                              lineJoin: 'round',
                            }}
                          />
                        )}
                        {seg.level !== 'lancar' && midPt && (
                          <Marker
                            position={midPt}
                            icon={createOsmandCongestionIcon(
                              seg.level,
                              seg.speedKmh,
                              counterMarkerRotationDeg
                            )}
                          >
                            <Popup>
                              <div className="text-xs space-y-0.5">
                                <strong className="text-slate-900 block">
                                  OsmAnd Trafik: {seg.roadName}
                                </strong>
                                <span className="text-slate-600 block">
                                  Kelajuan Semasa: {seg.speedKmh} km/j · Kelewatan +
                                  {Math.max(1, Math.round(seg.delaySeconds / 60))}{' '}
                                  min
                                </span>
                              </div>
                            </Popup>
                          </Marker>
                        )}
                      </span>
                    );
                  })}
            </>
          )}

          {/* Penanda Lokasi Mula */}
          {start && !navigating && (
            <Marker
              position={[start.lat, start.lon]}
              icon={startMarkerIcon}
            >
              <Popup>
                <div className="text-xs">
                  <strong className="text-blue-700 block mb-0.5">Lokasi Mula</strong>
                  <span className="text-slate-700">{start.name}</span>
                </div>
              </Popup>
            </Marker>
          )}

          {/* Penanda Perhentian A */}
          {waypoint && (
            <Marker
              position={[waypoint.lat, waypoint.lon]}
              icon={waypointMarkerIcon}
            >
              <Popup>
                <div className="text-xs">
                  <strong className="text-slate-900 block mb-0.5">
                    Perhentian A
                  </strong>
                  <span className="text-slate-700">{waypoint.name}</span>
                </div>
              </Popup>
            </Marker>
          )}

          {/* Penanda Destinasi */}
          {destination && (
            <Marker
              position={[destination.lat, destination.lon]}
              icon={destinationMarkerIcon}
            >
              <Popup>
                <div className="text-xs">
                  <strong className="text-red-700 block mb-0.5">Destinasi</strong>
                  <span className="text-slate-700">{destination.name}</span>
                </div>
              </Popup>
            </Marker>
          )}

          {/* Penanda Langkah Belokan Semasa */}
          {activeStep && (
            <Marker position={activeStep.location} icon={activeStepIcon}>
              <Popup>
                <div className="text-xs">
                  <strong className="text-amber-700 block mb-0.5">
                    Langkah {stepIndex + 1}
                  </strong>
                  <span className="text-slate-800">{activeStep.instruction}</span>
                </div>
              </Popup>
            </Marker>
          )}

          {/* Garisan Pratonton Lencongan (Preview Detour Route) apabila pengguna memilih kad hentian */}
          {previewDetourCoordinates && previewDetourCoordinates.length > 1 && (
            <>
              <Polyline
                positions={previewDetourCoordinates}
                pathOptions={{
                  color: '#ffffff',
                  weight: 10,
                  opacity: 0.9,
                  lineCap: 'round',
                  lineJoin: 'round',
                }}
              />
              <Polyline
                positions={previewDetourCoordinates}
                pathOptions={{
                  color: '#2563eb',
                  weight: 6,
                  opacity: 0.95,
                  dashArray: '10 8',
                  lineCap: 'round',
                  lineJoin: 'round',
                }}
              />
            </>
          )}

          {/* Kad Panggilan POI (Search Along Route / Add Stop Layer) gaya Google Maps */}
          {isSearchAlongRouteActive &&
            searchAlongRoutePois.map((poi, idx) => {
              const isSelected = Boolean(
                selectedPreviewStopPoi &&
                  Math.abs(selectedPreviewStopPoi.place.lat - poi.place.lat) <
                    0.00005 &&
                  Math.abs(selectedPreviewStopPoi.place.lon - poi.place.lon) <
                    0.00005
              );
              return (
                <Marker
                  key={
                    poi.place.id ||
                    `sar-${poi.category}-${poi.place.lat}-${poi.place.lon}-${idx}`
                  }
                  position={[poi.place.lat, poi.place.lon]}
                  zIndexOffset={isSelected ? 1500 : 1150 + idx}
                  icon={createSearchAlongRouteCalloutIcon(poi, isSelected)}
                  eventHandlers={{
                    click(e) {
                      L.DomEvent.stopPropagation(e);
                      onSelectSearchAlongRoutePoi?.(poi);
                    },
                  }}
                />
              );
            })}

          {/* Semua Ikon POI (Dipilih dalam Layer "Ke mana?" & Semasa Navigasi Aktif — Termasuk Logo Jenama Stesen Minyak) */}
          {!isSearchAlongRouteActive &&
            memoizedPoiMarkers.map(({ item, idx, icon }) => (
              <Marker
                key={`map-poi-${item.categoryId}-${item.place.id || idx}-${item.place.lat.toFixed(5)}-${item.place.lon.toFixed(5)}`}
                position={[item.place.lat, item.place.lon]}
                zIndexOffset={720 + idx}
                icon={icon}
              >
                <Popup>
                  <div className="text-xs space-y-1.5 min-w-[165px]">
                    <strong className="text-slate-950 font-extrabold block leading-snug">
                      {item.place.shortName || item.place.name}
                    </strong>
                    {item.place.subtitle && (
                      <p className="text-[11px] text-slate-600 leading-snug">
                        {item.place.subtitle}
                      </p>
                    )}
                    {onSelectMapPoi && (
                      <button
                        type="button"
                        onClick={() => onSelectMapPoi(item.place)}
                        className="w-full mt-1 py-1.5 px-3 rounded-full bg-[#00a6fb] hover:bg-sky-500 text-white text-[11px] font-extrabold transition-colors cursor-pointer"
                      >
                        {navigating ? 'Tambah Hentian (Singgah)' : 'Pergi ke sini'}
                      </button>
                    )}
                  </div>
                </Popup>
              </Marker>
            ))}

          {/* 3D Vehicle Marker dengan Interpolasi Pergerakan Lancar (Smooth LatLng & Bearing Transition) */}
          {driverPosition && (
            <Smooth3DVehicleMarker
              targetPosition={driverPosition}
              targetBearingDeg={
                isOfm3DMap && navigating && !isTouched2DMode
                  ? 0
                  : targetBearingDeg
              }
              gps={gps}
              route={route}
              navigating={navigating}
              isMapTouched={isTouched2DMode || isSearchAlongRouteActive}
              settings={settings}
              batterySaverActive={batterySaverActive}
              maxNavigationZoom={MAX_NAVIGATION_ZOOM}
              project3DLatLng={isOfm3DMap ? project3DLatLng : null}
              register3DMarkerSync={isOfm3DMap ? register3DMarkerSync : null}
            />
          )}

          {/* Ikon Amaran Cuaca Buruk Kecil Berkelip Selama 10 Minit Pada Laluan Navigasi (Rain / Flood Alerts) */}
          {routeWeatherWarnings.map((wx) => {
            const minsLeft = Math.max(
              1,
              Math.ceil((wx.expiresAtMs - Date.now()) / 60000)
            );
            return (
              <Marker
                key={wx.id}
                position={[wx.lat, wx.lon]}
                zIndexOffset={950}
                icon={createRouteWeatherWarningIcon(wx, counterMarkerRotationDeg)}
              >
                <Popup>
                  <div className="text-xs space-y-1 max-w-[220px]">
                    <div className="flex items-center justify-between gap-2">
                      <strong
                        className={
                          wx.type === 'flood'
                            ? 'text-red-700 font-extrabold'
                            : 'text-sky-700 font-extrabold'
                        }
                      >
                        {wx.title}
                      </strong>
                      <span className="text-[10px] font-bold bg-amber-100 text-amber-900 px-1.5 py-0.5 rounded">
                        {minsLeft}m lagi
                      </span>
                    </div>
                    <p className="text-slate-700 text-[11px] leading-snug">
                      {wx.detail}
                    </p>
                    <p className="text-[10px] text-slate-500 font-mono">
                      Hujan: {wx.precipitationMm} mm · Angin: {wx.windKmh} km/j ·{' '}
                      {wx.tempC}°C
                    </p>
                  </div>
                </Popup>
              </Marker>
            );
          })}

          {/* Pin Catatan Laporan Tempatan Pengguna (Gaya Waze) */}
          {reports.map((report) => (
            <Marker
              key={report.id}
              position={[report.lat, report.lon]}
              icon={createReportIcon(report.category, counterMarkerRotationDeg)}
            >
              <Popup>
                <div className="text-xs space-y-1">
                  <strong className="text-slate-900 block">{report.label}</strong>
                  <p className="text-slate-500 text-[11px]">
                    Masa: {report.createdAt} · Catatan Tempatan
                  </p>
                  <p className="text-[10px] text-amber-700 bg-amber-50 px-2 py-1 rounded">
                    Nota pelayar tempatan sahaja (belum disambungkan ke pelayan
                    komuniti).
                  </p>
                </div>
              </Popup>
            </Marker>
          ))}
        </MapContainer>
      </div>

      {/* Atribusi Peta */}
      <div
        className={`fixed right-2.5 z-20 transition-all ${
          navigating ? 'bottom-20' : 'bottom-2'
        } rounded-lg bg-white/90 backdrop-blur-xs px-2.5 py-1 text-[11px] text-slate-700 shadow-xs border border-slate-200/80`}
      >
        Peta{' '}
        <a
          href="https://www.openstreetmap.org/copyright"
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold text-blue-700 hover:underline"
        >
          {attributionLabel}
        </a>
      </div>
    </div>
  );
}
