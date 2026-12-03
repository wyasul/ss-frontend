import React, { useEffect, useRef, useState } from 'react';
import mapboxgl from 'mapbox-gl';
import 'mapbox-gl/dist/mapbox-gl.css';
import { isMobileDevice } from '../utils'; // Import the utility function

mapboxgl.accessToken = process.env.REACT_APP_MAPBOX_API_KEY || '';

const calculateBearing = (start, end) => {
  const startLat = start[1];
  const startLng = start[0];
  const endLat = end[1];
  const endLng = end[0];

  const y = Math.sin(endLng - startLng) * Math.cos(endLat);
  const x = Math.cos(startLat) * Math.sin(endLat) - Math.sin(startLat) * Math.cos(endLat) * Math.cos(endLng - startLng);
  const bearing = Math.atan2(y, x) * (180 / Math.PI);

  return (bearing + 360) % 360; // Normalize to 0-360
};

const calculateAverageBearing = (polylines) => {
  const bearings = polylines.map(polyline => {
    const start = polyline[0];
    const midpointIndex = Math.floor(polyline.length / 2);
    const midpoint = polyline[midpointIndex];
    return calculateBearing(start, midpoint);
  });

  const sumX = bearings.reduce((sum, bearing) => sum + Math.cos(bearing * Math.PI / 180), 0);
  const sumY = bearings.reduce((sum, bearing) => sum + Math.sin(bearing * Math.PI / 180), 0);
  const averageBearing = Math.atan2(sumY, sumX) * (180 / Math.PI);

  return (averageBearing + 360) % 360; // Normalize to 0-360
};

const Map = ({ polylines, mapId, activityInfo, photos, displayImages, setDisplayImages, onMapError, size = 'default', onPolylineHover, getHeatTracks }) => {
  const isLarge = size === 'large';
  const mapContainer = useRef(null);
  const map = useRef(null);
  const markersRef = useRef([]);
  const popupRef = useRef(null);
  const [is3D, setIs3D] = useState(true);
  const [isPhotoHovered, setIsPhotoHovered] = useState(false);
  const isPhotoHoveredRef = useRef(isPhotoHovered); // Ref to track hover state
  const lineColor = isLarge ? '#ff6b35' : '#f75002';
  const selectedLineColor = '#5ee06a';
  const lineWidth = isLarge ? 2.5 : 4;
  const hoveredLineWidth = lineWidth + 3;
  const hitAreaWidth = 20;
  const casingWidth = isLarge ? 5 : 0;
  const [mapError, setMapError] = useState(null);
  const [showHeat, setShowHeat] = useState(false);
  const [heatLoading, setHeatLoading] = useState(false);
  const heatTracksRef = useRef(null);

  // Week-of-tracks heat layer under the day's routes
  const toggleHeat = async () => {
    if (!map.current) return;
    const next = !showHeat;
    setShowHeat(next);
    const setHeatVisibility = (value) => {
      for (const id of ['heat-tracks-glow', 'heat-tracks']) {
        if (map.current.getLayer(id)) {
          map.current.setLayoutProperty(id, 'visibility', value);
        }
      }
    };
    if (!next) {
      setHeatVisibility('none');
      return;
    }
    try {
      if (map.current.getLayer('heat-tracks')) {
        setHeatVisibility('visible');
        return;
      }
      setHeatLoading(true);
      if (!heatTracksRef.current) {
        heatTracksRef.current = await getHeatTracks();
      }
      const tracks = heatTracksRef.current;
      if (!map.current || !Array.isArray(tracks) || tracks.length === 0) return;
      map.current.addSource('heat-tracks', {
        type: 'geojson',
        data: {
          type: 'Feature',
          properties: {},
          geometry: {
            type: 'MultiLineString',
            coordinates: tracks.map((t) => t.map((p) => [p[1], p[0]])),
          },
        },
      });
      // Slot beneath today's route lines so they stay prominent
      const beforeId = map.current.getLayer(`route-${mapId}-0-casing`)
        ? `route-${mapId}-0-casing`
        : map.current.getLayer(`route-${mapId}-0`)
          ? `route-${mapId}-0`
          : undefined;
      // Wide soft glow + bright core — overlapping lines don't stack opacity
      // in one layer, so visibility has to come from the styling itself
      map.current.addLayer(
        {
          id: 'heat-tracks-glow',
          type: 'line',
          source: 'heat-tracks',
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: { 'line-color': '#00c8ff', 'line-width': 7, 'line-opacity': 0.25, 'line-blur': 3 },
        },
        beforeId
      );
      map.current.addLayer(
        {
          id: 'heat-tracks',
          type: 'line',
          source: 'heat-tracks',
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: { 'line-color': '#b7f1ff', 'line-width': 1.8, 'line-opacity': 0.75 },
        },
        beforeId
      );
    } catch (e) {
      console.error('Heat tracks failed:', e);
      setShowHeat(false);
    } finally {
      setHeatLoading(false);
    }
  };

  // Parent re-renders pass new array identities every time; rebuilding the
  // map on identity alone tears down/recreates Mapbox constantly (slow, and
  // mouse events landing mid-teardown crash inside mapbox-gl). Only rebuild
  // when the actual content changes.
  const dataSigRef = useRef(null);

  useEffect(() => {
    const sig =
      `${mapId}|${(polylines || []).map((p) => p?.length).join(',')}` +
      `|${(activityInfo || []).map((a) => a?.url).join(',')}`;
    if (map.current && dataSigRef.current === sig) return;
    dataSigRef.current = sig;
    if (map.current) {
      map.current.remove();
      map.current = null;
      setShowHeat(false); // layers died with the old map
    }

    const initializeMap = async () => {
      if (!mapContainer.current) return; // Ensure map container is available

      try {
        // Validate polylines data
        if (!polylines || polylines.length === 0) {
          throw new Error('No valid polylines data available');
        }

        const bounds = new mapboxgl.LngLatBounds();
        let hasValidPoints = false;

        polylines.forEach((polyline) => {
          if (polyline && polyline.length > 0) {
            polyline.forEach((point) => {
              if (point && point.length >= 2 && !isNaN(point[0]) && !isNaN(point[1])) {
                bounds.extend([point[1], point[0]]);
                hasValidPoints = true;
              }
            });
          }
        });

        if (!hasValidPoints) {
          throw new Error('No valid coordinates found in polylines');
        }

        const averageBearing = calculateAverageBearing(polylines);
        map.current = new mapboxgl.Map({
          container: mapContainer.current,
          style: 'mapbox://styles/mapbox/satellite-v9',
          bounds: bounds,
          fitBoundsOptions: { padding: 75 },
          pitch: 45,
          bearing: averageBearing
        });

        map.current.on('load', () => {
          addMapSources();
          addMapLayers();
          setupPolylines();
          updateMarkers();
          toggle3D(true); // Initialize map in 3D view
          requestAnimationFrame(() => map.current?.resize());
        });
      } catch (error) {
        console.error('Error initializing map:', error);
        if (onMapError) {
          onMapError(error);
        }
        setMapError(`Map not displaying properly. Strava has rate limits 🤷‍♂️`);
      }
    };

    initializeMap();
  }, [polylines, mapId, activityInfo, onMapError]);

  // Tear down only on unmount (content changes are handled above)
  useEffect(
    () => () => {
      if (map.current) {
        map.current.remove();
        map.current = null;
      }
    },
    []
  );

  useEffect(() => {
    if (map.current) {
      updateMarkers();
    }
  }, [displayImages, photos]);

  useEffect(() => {
    if (!mapContainer.current) return;

    const observer = new ResizeObserver(() => {
      requestAnimationFrame(() => map.current?.resize());
    });
    observer.observe(mapContainer.current);

    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    isPhotoHoveredRef.current = isPhotoHovered;
  }, [isPhotoHovered]);

  const addMapSources = () => {
    if (!map.current) return;
    map.current.addSource('mapbox-dem', {
      type: 'raster-dem',
      url: 'mapbox://mapbox.terrain-rgb',
      tileSize: 512,
      maxzoom: 14,
    });

    map.current.setTerrain({ source: 'mapbox-dem', exaggeration: 1.5 });
  };

  const addMapLayers = () => {
    if (!map.current) return;
    map.current.addLayer({
      id: 'sky',
      type: 'sky',
      paint: {
        'sky-type': 'atmosphere',
        'sky-atmosphere-sun': [0.0, 0.0],
        'sky-atmosphere-sun-intensity': 15,
      },
    });
  };

  const setupPolylines = () => {
    if (!map.current) return;
    const sketchQueue = [];
    polylines.forEach((polyline, polylineIndex) => {
      const sourceId = `route-${mapId}-${polylineIndex}`;
      const layerId = `route-${mapId}-${polylineIndex}`;

      map.current.addSource(sourceId, {
        type: 'geojson',
        data: {
          type: 'Feature',
          properties: {
            name: activityInfo[polylineIndex].activityName,
            description: activityInfo[polylineIndex].description || '',
            activityId: `activity-${mapId}-${polylineIndex}`,
          },
          geometry: {
            type: 'LineString',
            coordinates: polyline.map(point => [point[1], point[0]]),
          },
        },
      });

      if (isLarge) {
        map.current.addLayer({
          id: `${layerId}-casing`,
          type: 'line',
          source: sourceId,
          layout: {
            'line-join': 'round',
            'line-cap': 'round',
          },
          paint: {
            'line-color': 'rgba(12, 12, 12, 0.75)',
            'line-width': casingWidth,
          },
        });
      }

      map.current.addLayer({
        id: layerId,
        type: 'line',
        source: sourceId,
        layout: {
          'line-join': 'round',
          'line-cap': 'round',
        },
        paint: {
          'line-color': lineColor,
          'line-width': lineWidth,
          'line-opacity': isLarge ? 0.92 : 1,
        },
      });

      // Invisible wide line on top of the visible one so routes are easy to
      // hover/click without needing pixel-perfect aim.
      map.current.addLayer({
        id: `${layerId}-hit`,
        type: 'line',
        source: sourceId,
        layout: {
          'line-join': 'round',
          'line-cap': 'round',
        },
        paint: {
          'line-color': lineColor,
          'line-width': hitAreaWidth,
          'line-opacity': 0,
        },
      });

      // 🎿💀 Sketchball: collect the steep, avalanche-flagged runs now; draw them
      // in a final pass so the yellow sits above EVERY track, not just this one.
      const sketchSegs = activityInfo[polylineIndex]?.sketchballInfo?.segments;
      if (Array.isArray(sketchSegs) && sketchSegs.length) {
        const runs = sketchSegs.filter((run) => Array.isArray(run) && run.length >= 2);
        if (runs.length) sketchQueue.push({ sourceId, layerId, runs });
      }

      setupPolylineInteractions(layerId, polylineIndex);
    });

    // Final pass — sketchball overlays on top of all tracks.
    sketchQueue.forEach(({ sourceId, layerId, runs }) => {
      const coords = runs.map((run) => run.map((pt) => [pt[1], pt[0]]));
      map.current.addSource(`${sourceId}-sketch`, {
        type: 'geojson',
        data: { type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: coords } },
      });
      map.current.addLayer({
        id: `${layerId}-sketch`,
        type: 'line',
        source: `${sourceId}-sketch`,
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#ffe100', 'line-width': lineWidth + 2, 'line-opacity': 1 },
      });
      runs.forEach((run) => {
        [run[0], run[run.length - 1]].forEach((pt) => {
          const el = document.createElement('div');
          el.textContent = '💀';
          el.style.fontSize = '18px';
          el.style.lineHeight = '18px';
          el.style.pointerEvents = 'none';
          new mapboxgl.Marker({ element: el }).setLngLat([pt[1], pt[0]]).addTo(map.current);
        });
      });
    });
  };

  const setupPolylineInteractions = (layerId, polylineIndex) => {
    if (!map.current || !mapContainer.current) return;
    const hitLayerId = `${layerId}-hit`;
    map.current.on('mouseenter', hitLayerId, e => {
      if (!isPhotoHoveredRef.current) {
        handleMouseEnter(e, layerId, polylineIndex);
      }
    });
    map.current.on('mouseleave', hitLayerId, () => {
      if (!isPhotoHoveredRef.current) {
        handleMouseLeave(layerId);
      }
    });
    map.current.on('click', hitLayerId, () => handlePolylineClick(polylineIndex));

    mapContainer.current.addEventListener(`mouseenter-${mapId}-${polylineIndex}`, event => handleCustomMouseEnter(event, layerId));
    mapContainer.current.addEventListener(`mouseleave-${mapId}-${polylineIndex}`, event => handleCustomMouseLeave(event, layerId));

    photos.forEach((photo, k) => {
      mapContainer.current.addEventListener(`mouseenter-photo-${mapId}-${polylineIndex}-${k}`, event => handlePhotoMouseEnterGallery(event, layerId));
      mapContainer.current.addEventListener(`mouseleave-photo-${mapId}-${polylineIndex}-${k}`, event => handlePhotoMouseLeaveGallery(event, layerId));
    });
  };

  const handleMouseEnter = (e, layerId, polylineIndex) => {
    resetPolylines();
    clearAllHoveredActivities();
    map.current.getCanvas().style.cursor = 'pointer';
    map.current.setPaintProperty(layerId, 'line-color', selectedLineColor);
    map.current.setPaintProperty(layerId, 'line-width', hoveredLineWidth);
    map.current.moveLayer(layerId);
    // Keep the yellow sketchball overlay above the hovered (highlighted) line.
    if (map.current.getLayer(`${layerId}-sketch`)) map.current.moveLayer(`${layerId}-sketch`);

    const coordinates = e.lngLat;
    const name = e.features[0].properties.name;
    const description = e.features[0].properties.description;
    const activityId = e.features[0].properties.activityId;

    highlightPhotos(activityInfo[polylineIndex].photos);
    highlightActivityElement(activityId);
    showPopup(coordinates, name, description);
    if (onPolylineHover) {
      onPolylineHover(activityInfo[polylineIndex]);
    }

    if (isPhotoHoveredRef.current) {
      map.current.on('mouseleave', layerId, () => handleMouseLeave(layerId));
    }
  };

  const handleMouseLeave = (layerId) => {
    map.current.getCanvas().style.cursor = '';
    map.current.setPaintProperty(layerId, 'line-color', lineColor);
    map.current.setPaintProperty(layerId, 'line-width', lineWidth);
    if (popupRef.current) {
      popupRef.current.remove();
      popupRef.current = null;
    }
    if (!isPhotoHoveredRef.current) {
      clearAllHoveredActivities();
      resetPhotoHighlights();
    }
  };

  const handlePolylineClick = (polylineIndex) => {
    if (isPhotoHoveredRef.current) return;
    const activityUrl = activityInfo[polylineIndex].url;
    const stravaId = activityUrl.split('/')[4];

    if (isMobileDevice()) {
      window.location.href = `strava://activities/${stravaId}`;
    } else {
      window.open(activityUrl, '_blank');
    }
  };

  const handleCustomMouseEnter = (event, layerId) => {
    resetPolylines();
    clearAllHoveredActivities();
    map.current.setPaintProperty(layerId, 'line-color', selectedLineColor);
    map.current.setPaintProperty(layerId, 'line-width', hoveredLineWidth);
    map.current.moveLayer(layerId);
    // Keep the yellow sketchball overlay above the hovered (highlighted) line.
    if (map.current.getLayer(`${layerId}-sketch`)) map.current.moveLayer(`${layerId}-sketch`);
    highlightPhotos(event.detail.photos);
  };

  const handleCustomMouseLeave = (event, layerId) => {
    map.current.setPaintProperty(layerId, 'line-color', lineColor);
    map.current.setPaintProperty(layerId, 'line-width', lineWidth);
    clearAllHoveredActivities();
    resetPhotoHighlights();
  };

  const handlePhotoMouseEnterGallery = (event, layerId) => {
    const photo = event.detail.photo;
    const polylineIndex = event.detail.polylineIndex;
    setIsPhotoHovered(true);

    const activityId = `activity-${mapId}-${polylineIndex}`;
    resetPolylines();
    clearAllHoveredActivities();
    map.current.setPaintProperty(layerId, 'line-color', selectedLineColor);
    map.current.setPaintProperty(layerId, 'line-width', hoveredLineWidth);
    map.current.moveLayer(layerId);
    // Keep the yellow sketchball overlay above the hovered (highlighted) line.
    if (map.current.getLayer(`${layerId}-sketch`)) map.current.moveLayer(`${layerId}-sketch`);
    highlightActivityElement(activityId);
    highlightPhotos([photo]);
  };

  const handlePhotoMouseLeaveGallery = (event, layerId) => {
    const polylineIndex = event.detail.polylineIndex;
    setIsPhotoHovered(false);
    map.current.setPaintProperty(layerId, 'line-color', lineColor);
    map.current.setPaintProperty(layerId, 'line-width', lineWidth);
    clearAllHoveredActivities();
    resetPhotoHighlights();
  };

  const handlePhotoMouseEnterMap = (event, mapId) => {
    resetPolylines();
    clearAllHoveredActivities();
    const photo = event.detail.photo;
    const polylineIndex = event.detail.polylineIndex;
    setIsPhotoHovered(true);

    const activityId = `activity-${mapId}-${polylineIndex}`;

    resetPolylines();
    clearAllHoveredActivities();
    map.current.setPaintProperty(`route-${mapId}-${polylineIndex}`, 'line-color', selectedLineColor);
    map.current.setPaintProperty(`route-${mapId}-${polylineIndex}`, 'line-width', hoveredLineWidth);
    map.current.moveLayer(`route-${mapId}-${polylineIndex}`);
    highlightActivityElement(activityId);
    highlightPhotos([photo]);
  };

  const handlePhotoMouseLeaveMap = (event, mapId) => {
    const polylineIndex = event.detail.polylineIndex;
    setIsPhotoHovered(false);
    setTimeout(() => {
      if (!isPhotoHoveredRef.current) {
        map.current.setPaintProperty(`route-${mapId}-${polylineIndex}`, 'line-color', lineColor);
        map.current.setPaintProperty(`route-${mapId}-${polylineIndex}`, 'line-width', lineWidth);
        clearAllHoveredActivities();
        resetPhotoHighlights();
      }
    }, 0); // Add a small delay to allow state to update
  };

  const resetPolylines = () => {
    polylines.forEach((_, index) => {
      const resetLayerId = `route-${mapId}-${index}`;
      if (map.current.getLayer(resetLayerId)) {
        map.current.setPaintProperty(resetLayerId, 'line-color', lineColor);
        map.current.setPaintProperty(resetLayerId, 'line-width', lineWidth);
      }
    });
  };

  const clearAllHoveredActivities = () => {
    const hoveredElements = document.querySelectorAll('.hovered');
    hoveredElements.forEach(element => element.classList.remove('hovered'));
  };

  const highlightPhotos = (photos) => {
    photos.forEach(photo => {
      const photoMarkers = document.querySelectorAll(`.photo-marker[data-url="${photo.photo}"]`);
      photoMarkers.forEach(marker => marker.classList.add('highlighted-photo'));
    });
  };

  const resetPhotoHighlights = () => {
    const photoMarkers = document.querySelectorAll('.highlighted-photo');
    photoMarkers.forEach(marker => marker.classList.remove('highlighted-photo'));
  };

  const highlightActivityElement = (activityId) => {
    const activityElement = document.getElementById(activityId);
    if (activityElement) {
      activityElement.classList.add('hovered');
    }
  };

  const escapeHtml = (text) =>
    String(text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const MAX_POPUP_DESCRIPTION_LENGTH = 140;

  const showPopup = (coordinates, name, description) => {
    if (popupRef.current) {
      popupRef.current.remove();
    }

    let html = `<p>${escapeHtml(name)}</p>`;
    const desc = description ? String(description).trim() : '';
    if (desc) {
      const truncated = desc.length > MAX_POPUP_DESCRIPTION_LENGTH
        ? `${escapeHtml(desc.slice(0, MAX_POPUP_DESCRIPTION_LENGTH).trimEnd())}... <em>(read more)</em>`
        : escapeHtml(desc);
      html += `<p class="popup-description">${truncated}</p>`;
    }

    const popup = new mapboxgl.Popup({ closeButton: false, closeOnClick: false })
      .setLngLat(coordinates)
      .setHTML(html)
      .addTo(map.current);

    document.querySelector('.mapboxgl-popup-content').classList.add('custom-popup');
    popupRef.current = popup;
  };

  const removePopup = () => {
    if (popupRef.current) {
      popupRef.current.remove();
      popupRef.current = null;
    }
  };

  // Privacy: a geotag far from the actual track is usually a house, parking
  // lot, or trailhead — don't pin those on the map. ~0.6 km from any track point.
  const PHOTO_MAX_KM_FROM_TRACK = 0.6;
  const nearTrack = (lat, lng) => {
    const cosLat = Math.cos((lat * Math.PI) / 180);
    const maxDeg2 = (PHOTO_MAX_KM_FROM_TRACK / 111.32) ** 2;
    for (const poly of polylines) {
      if (!Array.isArray(poly)) continue;
      for (const pt of poly) {
        if (!Array.isArray(pt) || pt.length < 2) continue;
        const dLat = pt[0] - lat;
        const dLng = (pt[1] - lng) * cosLat;
        if (dLat * dLat + dLng * dLng <= maxDeg2) return true;
      }
    }
    return false;
  };

  const updateMarkers = () => {
    // Remove existing markers
    markersRef.current.forEach(marker => marker.remove());
    markersRef.current = [];

    if (displayImages && photos.length > 0) {
      photos.forEach((photo) => {
        if (photo.lat && photo.lng && nearTrack(photo.lat, photo.lng)) {
          const el = document.createElement('div');
          // Sizing/border live in CSS so the large map can render these as small
          // pins that grow back to full size on hover (polylines stay readable).
          el.className = `photo-marker${isLarge ? ' photo-marker--pin' : ''}`;
          el.style.backgroundImage = `url(${photo.photo})`;
          el.dataset.url = photo.photo;

          const marker = new mapboxgl.Marker(el)
            .setLngLat([photo.lng, photo.lat])
            .setPopup(
              new mapboxgl.Popup({ anchor: 'center' })
                .setHTML(`<img src="${photo.photo}" alt="Photo" style="width: 200px; height: 200px; border-radius: 10px;" />`)
            )
            .addTo(map.current);

          markersRef.current.push(marker);

          el.addEventListener('mouseenter', () => handlePhotoMouseEnterMap({ detail: { photo, polylineIndex: photo.polylineIndex } }, mapId));
          el.addEventListener('mouseleave', () => handlePhotoMouseLeaveMap({ detail: { photo, polylineIndex: photo.polylineIndex } }, mapId));
        }
      });
    }
  };

  const toggle3D = (enable3D) => {
    if (enable3D) {
      const averageBearing = calculateAverageBearing(polylines);
      map.current.easeTo({ pitch: 30, bearing: averageBearing });
      map.current.dragPan.enable(); // Enable drag pan for 3D
      map.current.dragRotate.enable(); // Enable drag rotate for 3D
    } else {
      map.current.easeTo({ pitch: 0, bearing: 0 });
      // map.current.dragPan.disable(); // Disable drag pan for 2D
      map.current.dragRotate.disable(); // Disable drag rotate for 2D
    }
    setIs3D(enable3D);
  };

  const photosWithCoordinates = photos.filter(photo => photo.lat && photo.lng);

  return (
    <div className={`map-wrapper${isLarge ? ' map-wrapper--large' : ''}`}>
      {mapError ? (
        <div className="map-error-message">{mapError}</div>
      ) : (
        <>
          <div id={`map-${mapId}`} ref={mapContainer} className="map-canvas" />
          <div className="map-controls">
            {photosWithCoordinates.length > 0 && (
              <button
                type="button"
                className="map-control-btn"
                onClick={() => setDisplayImages(!displayImages)}
              >
                {displayImages ? 'Hide photos' : 'Show photos'}
              </button>
            )}
            <button
              type="button"
              className="map-control-btn"
              onClick={() => toggle3D(!is3D)}
            >
              {is3D ? '2D' : '3D'}
            </button>
            {getHeatTracks && (
              <button
                type="button"
                className="map-control-btn"
                onClick={toggleHeat}
                disabled={heatLoading}
              >
                {heatLoading ? 'Loading…' : showHeat ? 'Hide 1wk heatmap' : '1wk heatmap'}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
};

export default Map;
