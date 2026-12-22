import { sha256Hex } from './crypto';
import { formatOffsetISO } from './dates';
import { createTimestamp, mutateLocalDb } from './localStore';
import type { EventCategory, Gender } from '../types';

export const DEMO_VERIFICATION_CODE = '194508';
export const DEMO_CHAT_PASSPHRASE = 'joglo1945';

export const ASSETS = {
  heroBanner: '/src/assets/images/heritage_hero_banner_1797818240045.jpg',
  albumLebaran: '/src/assets/images/album_lebaran_gathering_1797818238941.jpg',
  albumVintage: '/src/assets/images/album_vintage_portrait_1797818240343.jpg',
  albumWedding: '/src/assets/images/album_wedding_ceremony_1797818241563.jpg',
  crestIcon: '/src/assets/images/family_crest_icon_1797818240529.jpg',
};

export async function seedFamilyDemoData(adminUid: string, adminName: string): Promise<void> {
  const codeHash = await sha256Hex(DEMO_VERIFICATION_CODE);
  const now = createTimestamp();

  const tomorrow = formatOffsetISO(1);
  const nextWeek = formatOffsetISO(7);
  const inThreeWeeks = formatOffsetISO(21);
  const inFourDays = formatOffsetISO(4);

  const bdaySoon = (() => {
    const d = new Date();
    d.setDate(d.getDate() + 5);
    return `1992-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  })();

  const annivSoon = (() => {
    const d = new Date();
    d.setDate(d.getDate() + 12);
    return `2018-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  })();

  // 1. Security settings prepared below

  // 2. Family members (3 generations, 10 members)
  const members = [
    {
      id: 'm_gen1_suharjo',
      fullName: 'H. Suharjo Wiryosudarmo',
      nickname: 'Eyang Harjo',
      gender: 'L',
      generation: 1,
      branch: 'Keluarga',
      birthDate: '1938-08-17',
      deathDate: '2016-05-03',
      birthPlace: 'Yogyakarta',
      city: 'Yogyakarta',
      occupation: 'Guru Besar Sejarah',
      bio: 'Pendiri trah keluarga besar Wiryosudarmo di Kotagede, Yogyakarta. Dikenal gemar mendokumentasikan catatan keluarga dan memimpin rapat tahunan.',
      photoUrl: ASSETS.albumVintage,
      anniversaryDate: '1962-06-12',
      parentId: '',
      spouseId: 'm_gen1_siti',
      relationLabel: 'Leluhur',
      linkedUid: '',
      isAlive: false,
      boardRole: '',
    },
    {
      id: 'm_gen1_siti',
      fullName: 'Hj. Siti Aminah',
      nickname: 'Eyang Siti',
      gender: 'P',
      generation: 1,
      branch: 'Keluarga',
      birthDate: '1942-04-21',
      deathDate: '',
      birthPlace: 'Solo',
      city: 'Yogyakarta',
      occupation: 'Pengrajin Batik & Ibu Rumah Tangga',
      bio: 'Menjaga rumah joglo keluarga dan resep masakan warisan untuk setiap momen halal bihalal.',
      photoUrl: ASSETS.albumVintage,
      anniversaryDate: '1962-06-12',
      parentId: '',
      spouseId: 'm_gen1_suharjo',
      relationLabel: 'Istri Leluhur',
      linkedUid: '',
      isAlive: true,
      boardRole: 'Penasihat Sepuh',
    },
    {
      id: 'm_gen2_bambang',
      fullName: 'Ir. Bambang Prasetyo',
      nickname: 'Pakde Bambang',
      gender: 'L',
      generation: 2,
      branch: 'Cabang Timur',
      birthDate: '1965-03-14',
      deathDate: '',
      birthPlace: 'Yogyakarta',
      city: 'Surabaya',
      occupation: 'Arsitek',
      bio: 'Putra sulung yang mengoordinasikan arisan trah wilayah Jawa Timur dan peremajaan data silsilah.',
      photoUrl: '',
      anniversaryDate: '1991-09-08',
      parentId: 'm_gen1_suharjo',
      spouseId: 'm_gen2_ratna',
      relationLabel: 'Putra Sulung',
      linkedUid: '',
      isAlive: true,
      boardRole: 'Ketua',
    },
    {
      id: 'm_gen2_ratna',
      fullName: 'Dra. Ratna Dewi',
      nickname: 'Bude Ratna',
      gender: 'P',
      generation: 2,
      branch: 'Cabang Timur',
      birthDate: '1968-11-02',
      deathDate: '',
      birthPlace: 'Malang',
      city: 'Surabaya',
      occupation: 'Dosen Sastra',
      bio: 'Aktif mengarsipkan foto tempo dulu serta mengurus buku kas dan dokumentasi pertemuan besar.',
      photoUrl: '',
      anniversaryDate: '1991-09-08',
      parentId: 'm_besan_sutrisno',
      spouseId: 'm_gen2_bambang',
      relationLabel: 'Menantu',
      linkedUid: '',
      isAlive: true,
      boardRole: 'Arsiparis',
    },
    {
      id: 'm_besan_sutrisno',
      fullName: 'H. Sutrisno Santoso',
      nickname: 'Eyang Sutrisno',
      gender: 'L',
      generation: 1,
      branch: 'Keluarga Besan',
      birthDate: '1940-02-14',
      deathDate: '2019-11-20',
      birthPlace: 'Malang',
      city: 'Malang',
      occupation: 'Purnawirawan Pendidik',
      bio: 'Ayahanda dari Bude Ratna Dewi (besan keluarga besar dari Malang).',
      photoUrl: '',
      anniversaryDate: '1965-05-10',
      parentId: '',
      spouseId: 'm_besan_endang',
      relationLabel: 'Leluhur Menantu / Besan',
      linkedUid: '',
      isAlive: false,
      boardRole: '',
    },
    {
      id: 'm_besan_endang',
      fullName: 'Hj. Endang Kusuma',
      nickname: 'Eyang Endang',
      gender: 'P',
      generation: 1,
      branch: 'Keluarga Besan',
      birthDate: '1944-09-08',
      deathDate: '',
      birthPlace: 'Kediri',
      city: 'Malang',
      occupation: 'Ibu Rumah Tangga',
      bio: 'Ibunda dari Bude Ratna Dewi (besan keluarga besar dari Malang).',
      photoUrl: '',
      anniversaryDate: '1965-05-10',
      parentId: '',
      spouseId: 'm_besan_sutrisno',
      relationLabel: 'Leluhur Menantu / Besan',
      linkedUid: '',
      isAlive: true,
      boardRole: '',
    },
    {
      id: 'm_gen2_sri',
      fullName: 'dr. Sri Rahayu',
      nickname: 'Bulek Ayu',
      gender: 'P',
      generation: 2,
      branch: 'Cabang Barat',
      birthDate: '1970-07-19',
      deathDate: '',
      birthPlace: 'Yogyakarta',
      city: 'Bandung',
      occupation: 'Dokter Anak',
      bio: 'Koordinator wilayah Jawa Barat & Jabodetabek sekaligus pengarah kegiatan bakti sosial keluarga.',
      photoUrl: '',
      anniversaryDate: '1996-02-14',
      parentId: 'm_gen1_suharjo',
      spouseId: 'm_gen2_hendra',
      relationLabel: 'Putri Kedua',
      linkedUid: '',
      isAlive: true,
      boardRole: 'Sekretaris',
    },
    {
      id: 'm_gen2_hendra',
      fullName: 'Hendra Wijaya',
      nickname: 'Om Hendra',
      gender: 'L',
      generation: 2,
      branch: 'Cabang Barat',
      birthDate: '1969-10-05',
      deathDate: '',
      birthPlace: 'Bandung',
      city: 'Bandung',
      occupation: 'Wiraswasta',
      bio: 'Mengelola pendanaan halal bihalal dan logistik acara reuni tahunan keluarga besar.',
      photoUrl: '',
      anniversaryDate: '1996-02-14',
      parentId: '',
      spouseId: 'm_gen2_sri',
      relationLabel: 'Menantu',
      linkedUid: '',
      isAlive: true,
      boardRole: 'Bendahara',
    },
    {
      id: 'm_gen3_dimas',
      fullName: 'Dimas Arya Prasetyo',
      nickname: 'Dimas',
      gender: 'L',
      generation: 3,
      branch: 'Cabang Timur',
      birthDate: bdaySoon,
      deathDate: '',
      birthPlace: 'Surabaya',
      city: 'Jakarta Selatan',
      occupation: 'Insinyur Perangkat Lunak',
      bio: 'Cucu pertama yang membantu digitalisasi pohon silsilah dan aplikasi komunikasi keluarga.',
      photoUrl: '',
      anniversaryDate: annivSoon,
      parentId: 'm_gen2_bambang',
      spouseId: 'm_gen3_nadia',
      relationLabel: 'Cucu Pertama',
      linkedUid: adminUid,
      isAlive: true,
      boardRole: 'Koordinator Digital',
    },
    {
      id: 'm_gen3_nadia',
      fullName: 'Nadia Larasati',
      nickname: 'Nadia',
      gender: 'P',
      generation: 3,
      branch: 'Cabang Timur',
      birthDate: '1994-05-27',
      deathDate: '',
      birthPlace: 'Jakarta',
      city: 'Jakarta Selatan',
      occupation: 'Desainer Komunikasi Visual',
      bio: 'Bertanggung jawab atas kurasi album foto kenangan serta undangan digital setiap acara.',
      photoUrl: ASSETS.albumWedding,
      anniversaryDate: annivSoon,
      parentId: '',
      spouseId: 'm_gen3_dimas',
      relationLabel: 'Menantu',
      linkedUid: '',
      isAlive: true,
      boardRole: '',
    },
    {
      id: 'm_gen3_raka',
      fullName: 'Raka Mahendra',
      nickname: 'Raka',
      gender: 'L',
      generation: 3,
      branch: 'Cabang Barat',
      birthDate: '1998-09-12',
      deathDate: '',
      birthPlace: 'Bandung',
      city: 'Bandung',
      occupation: 'Fotografer Dokumenter',
      bio: 'Mendokumentasikan setiap kumpul keluarga besar, pernikahan, dan syukuran trah.',
      photoUrl: '',
      anniversaryDate: '',
      parentId: 'm_gen2_sri',
      spouseId: '',
      relationLabel: 'Cucu Kedua',
      linkedUid: '',
      isAlive: true,
      boardRole: 'Dokumentasi',
    },
    {
      id: 'm_gen3_anisa',
      fullName: 'Anisa Putri Rahayu',
      nickname: 'Anisa',
      gender: 'P',
      generation: 3,
      branch: 'Cabang Barat',
      birthDate: '2001-01-30',
      deathDate: '',
      birthPlace: 'Bandung',
      city: 'Yogyakarta',
      occupation: 'Mahasiswi Pascasarjana',
      bio: 'Aktif mendampingi Eyang Siti di Yogyakarta serta membantu koordinasi acara lintas generasi.',
      photoUrl: '',
      anniversaryDate: '',
      parentId: 'm_gen2_sri',
      spouseId: '',
      relationLabel: 'Cucu Ketiga',
      linkedUid: '',
      isAlive: true,
      boardRole: '',
    },
  ];

  // members saved in mutateLocalDb below

  // 3. Board contacts (3 key official officers)
  const board = [
    {
      id: 'bc_ketua',
      memberId: 'm_gen2_bambang',
      name: 'Ir. Bambang Prasetyo',
      roleTitle: 'Ketua Paguyuban',
      division: 'Pimpinan Inti',
      period: '2025–2028',
      workPhone: '0812-3000-1965',
      workEmail: 'ketua@wiryosudarmo.keluarga',
      region: 'Surabaya & Jawa Timur',
      orderIndex: 1,
    },
    {
      id: 'bc_sekretaris',
      memberId: 'm_gen2_sri',
      name: 'dr. Sri Rahayu',
      roleTitle: 'Sekretaris & Verifikator',
      division: 'Administrasi & Keamanan',
      period: '2025–2028',
      workPhone: '0813-4000-1970',
      workEmail: 'sekretaris@wiryosudarmo.keluarga',
      region: 'Bandung & Jawa Barat',
      orderIndex: 2,
    },
    {
      id: 'bc_bendahara',
      memberId: 'm_gen2_hendra',
      name: 'Hendra Wijaya',
      roleTitle: 'Bendahara Keluarga',
      division: 'Kas & Logistik Acara',
      period: '2025–2028',
      workPhone: '0811-5000-1969',
      workEmail: 'bendahara@wiryosudarmo.keluarga',
      region: 'Bandung & Jabodetabek',
      orderIndex: 3,
    },
  ];

  // board contacts saved in mutateLocalDb below

  // 4. Shared albums + initial heritage photos
  const albums = [
    {
      id: 'alb_lebaran',
      title: 'Halal Bihalal & Lebaran',
      description: 'Kumpulan momen hangat pertemuan tahunan seluruh generasi di rumah joglo dan rumah cabang.',
      coverUrl: ASSETS.albumLebaran,
      year: 2026,
    },
    {
      id: 'alb_arsip',
      title: 'Arsip Tempo Dulu',
      description: 'Foto bersejarah Eyang dan suasana rumah keluarga era 1960–1980 sebagai pengingat akar kita.',
      coverUrl: ASSETS.albumVintage,
      year: 1965,
    },
    {
      id: 'alb_syukuran',
      title: 'Pernikahan & Syukuran',
      description: 'Dokumentasi akad, resepsi adat, dan tasyakuran penting anggota keluarga.',
      coverUrl: ASSETS.albumWedding,
      year: 2024,
    },
  ];

  // albums saved in mutateLocalDb below

  const photos = [
    {
      id: 'ph_lebaran_1',
      albumId: 'alb_lebaran',
      title: 'Silaturahmi Ruang Tengah',
      caption: 'Momen tawa bersama Eyang, orang tua, dan cucu-cucu saat Lebaran hari pertama.',
      imageUrl: ASSETS.albumLebaran,
      takenDate: '2026-03-31',
    },
    {
      id: 'ph_arsip_1',
      albumId: 'alb_arsip',
      title: 'Potret Beranda 1965',
      caption: 'Eyang Suharjo & Eyang Siti di beranda kayu rumah lama sebelum renovasi pendopo.',
      imageUrl: ASSETS.albumVintage,
      takenDate: '1965-08-17',
    },
    {
      id: 'ph_syukuran_1',
      albumId: 'alb_syukuran',
      title: 'Malam Resepsi Taman Melati',
      caption: 'Syukuran pernikahan Dimas dan Nadia di bawah untaian melati dan lampu halaman.',
      imageUrl: ASSETS.albumWedding,
      takenDate: '2024-09-08',
    },
  ];

  // photos saved in mutateLocalDb below

  // 5. Integrated family calendar events
  const events = [
    {
      id: 'ev_rapat_pengurus',
      title: 'Rapat Koordinasi Pengurus & Verifikasi Data',
      category: 'rapat',
      date: tomorrow,
      time: '19:30',
      location: 'Pertemuan Daring (Tautan di Obrolan Pengurus)',
      description: 'Membahas pembaruan pohon silsilah generasi ke-4 serta persiapan kas tahunan keluarga.',
      organizerName: 'dr. Sri Rahayu',
    },
    {
      id: 'ev_arisan_triwulan',
      title: 'Arisan & Temu Kangen Triwulan',
      category: 'arisan',
      date: nextWeek,
      time: '10:00',
      location: 'Rumah Pakde Bambang, Surabaya',
      description: 'Kumpul santai cabang Timur dan perwakilan Bandung, makan siang bersama dan arisan rutin.',
      organizerName: 'Ir. Bambang Prasetyo',
    },
    {
      id: 'ev_syukuran_eyang',
      title: 'Pengajian & Syukuran Doa Bersama',
      category: 'syukuran',
      date: inThreeWeeks,
      time: '09:00',
      location: 'Joglo Kotagede, Yogyakarta',
      description: 'Doa bersama untuk almarhum Eyang Harjo dan tasyakuran kesehatan seluruh keluarga.',
      organizerName: 'Anisa Putri Rahayu',
    },
  ];

  mutateLocalDb((draft) => {
    draft.settings.security = {
      codeHash,
      securityQuestion: 'Di kota mana rumah joglo leluhur keluarga besar berada?',
      chatKeyHint: 'joglo + tahun kemerdekaan (contoh dapat diubah pengurus)',
      familyName: 'Keluarga Besar Wiryosudarmo',
      originCity: 'Yogyakarta',
      updatedBy: adminUid,
      updatedAt: now,
    };

    for (const m of members) {
      draft.familyMembers[m.id] = {
        ...m,
        gender: m.gender as Gender,
        createdBy: adminUid,
        createdAt: now,
        updatedAt: now,
      };
    }

    for (const b of board) {
      draft.boardContacts[b.id] = {
        ...b,
        visibility: 'family',
        createdBy: adminUid,
        createdAt: now,
        updatedAt: now,
      };
    }

    for (const a of albums) {
      draft.albums[a.id] = {
        ...a,
        visibility: 'family',
        createdBy: adminUid,
        createdByName: adminName,
        createdAt: now,
        updatedAt: now,
      };
    }

    for (const p of photos) {
      draft.photos[p.id] = {
        ...p,
        visibility: 'family',
        uploaderId: adminUid,
        uploaderName: adminName,
        createdAt: now,
      };
    }

    for (const ev of events) {
      draft.events[ev.id] = {
        ...ev,
        category: ev.category as EventCategory,
        createdBy: adminUid,
        createdAt: now,
        updatedAt: now,
      };
    }

    draft.notifications['notif_welcome'] = {
      id: 'notif_welcome',
      title: 'Arsip Silsilah Keluarga Telah Siap',
      body: `Data awal Keluarga Besar Wiryosudarmo sudah dimuat. Jadwal rapat terdekat pada ${inFourDays}.`,
      type: 'announcement',
      targetScope: 'all',
      targetUid: '',
      relatedTab: 'tree',
      createdBy: adminUid,
      createdAt: now,
    };
  });
}
