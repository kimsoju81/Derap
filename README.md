# Derap 3.0 — Aplikasi Navigasi Jalan Raya Pintar Malaysia (OpenStreetMap & PWA)

**Derap** ialah aplikasi web progresif (**PWA**) navigasi jalan raya pintar untuk kegunaan di Malaysia yang dibina menggunakan **React, TypeScript, Vite, Express, Leaflet, MapLibre GL (OpenFreeMap 3D), OpenStreetMap, Nominatim, Photon, dan OSRM** dengan sokongan **Firebase** serta jambatan **Android Auto**. Aplikasi ini dibina menggunakan ekosistem peta terbuka tanpa bergantung kepada SDK proprietari Google Maps.

---

## 1. Ciri Utama & Aliran Aplikasi

1. **Menu Utama & Carian Destinasi Pantas ("Ke Mana?")**
   - Akses segera kepada alamat tersimpan (**Rumah**, **Kerja**), sejarah carian setempat, dan kategori POI Malaysia (*Warung, Petrol, ATM, Pengecas EV, Bank, Kedai, Beli-belah, Hotel, Masjid, Bengkel, Klinik*).
   - Carian lokasi masa nyata melalui proksi pelayan (`Nominatim`, `Photon`, dan fallback `ArcGIS World Geocoder`) berserta pilihan **Pilih di Peta** dan sokongan **Perhentian (Waypoint)**.
   - Pilihan penapisan laluan termasuk **Bebas Tol**, laluan alternatif, serta mod kenderaan (*Kereta, Motosikal, Basikal, Pejalan Kaki*).

2. **Pelbagai Gaya Peta Termasuk Peta Vektor 3D (OpenFreeMap)**
   - Menyokong peta **Standard (OSM)**, **3D (OpenFreeMap + Bangunan Extrusion)**, **Satelit**, **Topografi**, dan **Pengangkutan (Transport)**.
   - Garis laluan navigasi (*route polyline*) dipaparkan terus pada permukaan jalan 3D di bawah bangunan `fill-extrusion` agar sejajar walaupun kamera dicondongkan (*pitched* Head-Up).

3. **Mod Navigasi Aktif Belokan Demi Belokan (Turn-by-Turn)**
   - Papan tanda arah atas dengan ikon manuver, jarak ke simpang seterusnya, panduan lorong (*lane guidance*), serta **lencana nombor jalan & lebuh raya Malaysia** (*Route Shield / Highway Badge*) berkontras tinggi dengan garis luar hitam.
   - Bar telemetri kokpit memaparkan kelajuan semasa (`km/j`), amaran had laju, baki jarak, baki masa, waktu ketibaan (**ETA**), kawalan suara arahan (**Bahasa Melayu, Inggeris, Mandarin**), mod **Simulasi**, dan sokongan **Android Auto** (`android-auto/`).

4. **Laporan Komuniti, Peta Luar Talian & Peralatan Malaysia**
   - Laci laporan keadaan jalan (*Trafik Sesak, Polis & Penguatkuasa, Kemalangan, Bahaya Atas Jalan, Cuaca & Banjir*) dengan penyegerakan **Firebase Firestore** dan simpanan tempatan.
   - Muat turun **Peta Luar Talian** mengikut daerah di Malaysia (disimpan dalam Cache Storage melalui Service Worker).
   - Utiliti tambahan termasuk waktu solat Malaysia (JAKIM / Aladhan), arah Kiblat, cuaca tempatan, fasa bulan, air pasang surut, dan perkongsian lokasi.

---

## 2. Sokongan PWA & Konfigurasi `public/manifest.json`

Fail manifes web terletak di `public/manifest.json` dan dipautkan dalam `index.html`, manakala logik latar belakang dikendalikan oleh `public/sw.js` dan `src/hooks/usePWAInstall.ts`.

### Ringkasan Ahli `manifest.json` yang Disertakan

| Ahli Manifest | Tujuan & Konfigurasi dalam Derap |
| :--- | :--- |
| **`id`, `start_url`, `scope`** | Identiti aplikasi unik (`"/"`), URL mula (`"/?source=pwa"`), dan skop navigasi penuh (`"/"`). |
| **`icons`** | Ikon PNG patuh piawaian (`192x192`, `512x512` `any`, `512x512` `maskable` dengan zon selamat, serta `apple-touch-icon.png` `180x180` untuk iOS). |
| **`screenshots`** | Tangkapan skrin sebenar dalam format `wide` (`2712x1220`) dan `narrow` (`1220x2712`) untuk paparan pemasangan kaya (*Rich Install UI*). |
| **`display` & `display_override` (`tabbed`)** | Menyokong mod `standalone` serta mod berbilang tab **`tabbed`** bersama konfigurasi **`tab_strip`** (`home_tab` & `new_tab_button`) dan `window-controls-overlay`. |
| **`scope_extensions`** | Membenarkan domain berkaitan (`derap.my`, `maps.derap.my`, `auth.derap.my`, `derapmy.blogspot.com`) kekal di dalam skop PWA tanpa memaparkan bar alamat pelayar. |
| **`related_applications`** | Menghubungkan PWA dengan aplikasi natif pendamping Android Auto (`com.derap.navigation`) sambil mengekalkan `prefer_related_applications: false`. |
| **`iarc_rating_id`** | Kod pensijilan penarafan umur **IARC** (boleh diganti dengan ID sijil rasmi stor apabila diterbitkan ke Microsoft Store / Play Store). |
| **`file_handlers`** | Membolehkan Derap membuka fail laluan dan titik hentian secara terus dari OS (`.gpx`, `.geojson`, `.kml`). |
| **`launch_handler`** | Menggunakan `client_mode: ["focus-existing", "auto"]` supaya pautan baharu memfokuskan tetingkap Derap sedia ada (single-instance). |
| **`protocol_handlers`** | Mendaftarkan protokol **`geo:`** (`/?geo=%s`) dan **`web+derap:`** (`/?derap=%s`) pada sistem operasi. |
| **`share_target`** | Membolehkan aplikasi lain berkongsi teks lokasi, koordinat, atau URL terus ke Derap (`/?action=share-target`). |
| **`widgets`** | Mentakrifkan **Windows Adaptive Card Widget** (`derap-nav-widget`) merujuk templat `/widgets/derap-nav-widget.json` dan data `/widgets/derap-nav-data.json`. |
| **`edge_side_panel`** | Mengaktifkan sokongan panel sisi **Microsoft Edge** dengan kelebaran pilihan `400px`. |
| **`note_taking`** | Mendaftarkan keupayaan catatan perjalanan (`new_note_url: "/?action=new-note"`) untuk integrasi menu konteks OS. |
| **`shortcuts`** | Pintasan skrin utama pantas untuk *Cari Destinasi*, *Nota Perjalanan Baharu*, dan *Peta Luar Talian*. |

### API Service Worker Latar Belakang (`public/sw.js`)

- **Background Sync API (`sync`)**: Menangguhkan tugasan seperti laporan jalan raya atau nota perjalanan semasa luar talian (`derap-background-sync`, `derap-sync-reports`, `derap-sync-notes`) dan menyegerakkannya secara automatik sebaik sambungan internet stabil.
- **Periodic Background Sync API (`periodicsync`)**: Mengemas kini fail teras aplikasi, manifes, dan data widget secara berkala di latar belakang (`derap-periodic-sync`) supaya data terkini tersedia serta-merta apabila aplikasi dilancarkan.
- **Web Push Notifications API (`push`, `notificationclick`)**: Memaparkan notifikasi pop-up sistem (amaran jalan raya, kemas kini trafik & status navigasi langsung) walaupun tetingkap aplikasi Derap tidak dibuka.
- **Windows Widgets Lifecycle (`widgetinstall`, `widgetresume`, `widgetclick`)**: Mengemas kini kad Adaptive Card widget pada papan Windows Widgets (`Win + W`).

---

## 3. Pemasangan & Cara Menjalankan Aplikasi

```bash
# 1. Pasang semua kebergantungan
npm install

# 2. Jalankan pelayan pembangunan (Express + Vite pada port 3000)
npm run dev

# 3. Semak jenis TypeScript
npm run lint

# 4. Bina untuk produksi
npm run build

# 5. Jalankan pelayan produksi
NODE_ENV=production npm start
```

---

## 4. Struktur Projek Utama

```text
├── public/
│   ├── manifest.json               # Web App Manifest lengkap (PWA)
│   ├── sw.js                       # Service Worker (Offline Cache, Sync, Periodic Sync, Push, Widgets)
│   ├── pwa-192x192.png             # Ikon PWA standard 192x192
│   ├── pwa-512x512.png             # Ikon PWA standard 512x512
│   ├── pwa-maskable-512x512.png    # Ikon PWA maskable 512x512 (dengan zon selamat)
│   ├── apple-touch-icon.png        # Ikon iOS Safari 180x180
│   └── widgets/
│       ├── derap-nav-widget.json   # Templat Adaptive Card Windows Widget
│       └── derap-nav-data.json     # Data lalai Windows Widget
├── src/
│   ├── App.tsx                     # Logik utama navigasi, GPS, laluan & PWA
│   ├── components/                 # Komponen UI (MapView, NavigationPanel, PeralatanModal, PWAInstallButton, dll.)
│   ├── hooks/usePWAInstall.ts      # Hook pemasangan PWA, Background Sync, Periodic Sync & Web Push
│   ├── services/                   # Enjin routing (OSRM), geocoding (Nominatim/Photon) & Android Auto bridge
│   └── utils/                      # Utiliti suara TTS, koordinat, cuaca/solat & pemformatan
├── android-auto/                   # Modul projek pendamping Android Auto (com.derap.navigation)
├── server.ts                       # Pelayan Express (proksi jubin peta, geokod & TTS)
└── index.html                      # Pautan manifest.json & tag meta PWA / iOS
```

---

## 5. Polisi Penggunaan API Awam & Sumber Data Terbuka

- **OpenStreetMap & OpenFreeMap**: Data peta dilesenkan di bawah [ODbL (`© OpenStreetMap contributors`)](https://www.openstreetmap.org/copyright). Elakkan muat turun pukal berlebihan pada pelayan jubin awam.
- **Nominatim & Photon**: Permintaan geokod melalui proksi pelayan `/api/geocode/*` dengan cache memori sementara bagi mematuhi had penggunaan.
- **OSRM (`router.project-osrm.org`)**: Digunakan untuk pengiraan laluan awam; bagi skala produksi besar, tukar URL asas dalam `src/services/routing.ts` kepada pelayan OSRM/Valhalla hos sendiri.

---

## 6. Pautan Rasmi & Komuniti

- **Keluaran & Kod Sumber**: https://github.com/kimsoju81/derap/releases
- **Blog Rasmi Derap**: https://derapmy.blogspot.com/
- **Komuniti Facebook**: https://www.facebook.com/share/1JhRDMLTNC/
