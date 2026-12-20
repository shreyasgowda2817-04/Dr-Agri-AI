import { useEffect, useState } from 'react';
import { MapContainer, Marker, TileLayer, useMapEvents } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import { Compass, MapPin, X } from 'lucide-react';
import { toast } from 'react-toastify';

delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
});

const DEFAULT_TILE_URL =
  import.meta.env.VITE_MAP_TILE_URL || 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
const INDIA_VIEW_CENTER = [12.9716, 77.5946];

const ClickPinHandler = ({ onPick }) => {
  useMapEvents({
    click(e) {
      const lat = Number(e.latlng.lat.toFixed(6));
      const lng = Number(e.latlng.lng.toFixed(6));
      if (Math.abs(lat) > 1e-6 || Math.abs(lng) > 1e-6) {
        onPick({ lat, lng });
      }
    },
  });
  return null;
};

/**
 * Interactive Leaflet Delivery Pin Picker.
 * Never fabricates a pin automatically — user explicitly clicks the map or approves GPS.
 */
const AddressPinPickerModal = ({ isOpen, initialCoords, onClose, onConfirm }) => {
  const [pin, setPin] = useState(initialCoords || null);
  const [locating, setLocating] = useState(false);

  useEffect(() => {
    if (isOpen) setPin(initialCoords || null);
  }, [isOpen, initialCoords]);

  if (!isOpen) return null;

  const useBrowserGps = () => {
    if (!navigator.geolocation) {
      toast.error('Geolocation is not supported in this browser.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setPin({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
        });
        setLocating(false);
      },
      () => {
        toast.error('Location permission denied. Click directly on the map to pin your address.');
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  return (
    <div className="fixed inset-0 z-[120] bg-slate-950/60 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-xl w-full p-5 shadow-2xl space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-gray-900 flex items-center gap-2">
              <MapPin size={18} className="text-[#047857]" /> Confirm Delivery Pin
            </h3>
            <p className="text-xs text-gray-500 mt-0.5">
              Tap the map to drop your exact delivery pin or use device GPS.
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-gray-100 cursor-pointer">
            <X size={18} />
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2">
          <span className="font-medium text-gray-700">
            {pin ? `Selected Pin: ${pin.lat}, ${pin.lng}` : 'No pin placed yet — tap the map below'}
          </span>
          <button
            type="button"
            onClick={useBrowserGps}
            disabled={locating}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#047857] text-white font-semibold cursor-pointer"
          >
            <Compass size={13} /> {locating ? 'Locating...' : 'Use GPS'}
          </button>
        </div>

        <div className="h-72 rounded-xl overflow-hidden border border-gray-200">
          <MapContainer center={pin ? [pin.lat, pin.lng] : INDIA_VIEW_CENTER} zoom={pin ? 14 : 6} style={{ height: '100%', width: '100%' }}>
            <TileLayer url={DEFAULT_TILE_URL} attribution="&copy; OpenStreetMap" />
            <ClickPinHandler onPick={setPin} />
            {pin && <Marker position={[pin.lat, pin.lng]} />}
          </MapContainer>
        </div>

        <div className="flex gap-2">
          <button type="button" onClick={onClose} className="flex-1 py-2.5 rounded-xl border border-gray-200 text-sm font-medium text-gray-700 cursor-pointer">
            Cancel
          </button>
          <button
            type="button"
            disabled={!pin}
            onClick={() => onConfirm(pin)}
            className="flex-1 py-2.5 rounded-xl bg-[#047857] hover:bg-emerald-800 text-white text-sm font-semibold disabled:opacity-40 cursor-pointer"
          >
            Confirm Pin
          </button>
        </div>
      </div>
    </div>
  );
};

export default AddressPinPickerModal;
