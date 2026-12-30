export type MaturityRating = 'G' | 'PG' | 'PG-13' | 'R';
export type MediaType = 'movie' | 'show';
export type ReleaseStatus = 'new_season' | 'new_episode' | 'announcement' | 'live';
export type CatalogSort = 'featured' | 'popular' | 'newest' | 'title';

export const ALLOWED_RELEASE_STATUSES: ReleaseStatus[] = ['new_season', 'new_episode', 'announcement', 'live'];

export interface AudioTrackOption {
  code: string;
  label: string;
  channelFormat?: string;
}

export interface SubtitleTrackOption {
  code: string;
  label: string;
}

export interface MediaItem {
  id: string;
  mediaType: MediaType;
  seasonsLabel?: string;
  title: string;
  tagline: string;
  synopsis: string;
  explanation?: string;
  director: string;
  cast: string[];
  year: number;
  country: string;
  durationLabel: string;
  durationSeconds: number;
  maturityRating: MaturityRating;
  genres: string[];
  quality: '4K HDR' | '1080p HD';
  audio: 'Dolby Atmos' | '5.1 Surround';
  audioTracks?: AudioTrackOption[];
  subtitleTracks?: SubtitleTrackOption[];
  backdropUrl: string;
  mediaFilename?: string;
  featured: boolean;
  trendingRank?: number;
  viewCount?: number;
  popularityScore?: number;
  isUpcoming?: boolean;
  releaseDateLabel?: string;
  releaseStatus?: ReleaseStatus | null;
  isCustom?: boolean;
  introStartSec?: number | null;
  introEndSec?: number | null;
  recapEndSec?: number | null;
}

export interface CatalogEpisode {
  id: string;
  mediaId: string;
  seasonNumber: number;
  episodeNumber: number;
  title: string;
  synopsis: string;
  durationLabel: string;
  durationSeconds: number;
  thumbnailUrl: string;
  mediaFilename: string;
  introStartSec?: number | null;
  introEndSec?: number | null;
  recapEndSec?: number | null;
}

export const MATURITY_LEVELS: Record<MaturityRating, number> = {
  G: 0,
  PG: 1,
  'PG-13': 2,
  R: 3,
};

export function isRatingAllowed(itemRating: MaturityRating, profileMaxRating: MaturityRating): boolean {
  return MATURITY_LEVELS[itemRating] <= MATURITY_LEVELS[profileMaxRating];
}

export const MEDIA_CATALOG: MediaItem[] = [
  {
    id: 'meridian-nine',
    mediaType: 'movie',
    title: 'Meridian Nine',
    tagline: 'Forty thousand kilometers above Earth, silence carries a pulse.',
    synopsis:
      'After an orbital observatory records an unscheduled gravitational shift above the Pacific, lone telemetry engineer Mara Vance must decode an impossible transmission before station power fails.',
    director: 'Henrik Lindqvist',
    cast: ['Clara Johansson', 'Dev Patel', 'Mads Lindholm'],
    year: 2025,
    country: 'United States',
    durationLabel: '2h 18m',
    durationSeconds: 24,
    maturityRating: 'PG-13',
    genres: ['Sci-Fi', 'Drama'],
    quality: '4K HDR',
    audio: 'Dolby Atmos',
    audioTracks: [
      { code: 'en', label: 'English [Original]', channelFormat: 'Dolby Atmos' },
      { code: 'es', label: 'Español', channelFormat: '5.1 Surround' },
      { code: 'fr', label: 'Français', channelFormat: '5.1 Surround' },
      { code: 'ja', label: '日本語', channelFormat: '5.1 Surround' },
    ],
    subtitleTracks: [
      { code: 'en-cc', label: 'English [CC]' },
      { code: 'es', label: 'Español' },
      { code: 'fr', label: 'Français' },
      { code: 'ja', label: '日本語' },
      { code: 'de', label: 'Deutsch' },
    ],
    backdropUrl: '/src/assets/images/cinema_meridian_nine_1795041005320.jpg',
    mediaFilename: 'meridian-nine.mp4',
    featured: true,
    trendingRank: 1,
    viewCount: 320_400,
    popularityScore: 98,
  },
  {
    id: 'velvet-alibi',
    mediaType: 'show',
    seasonsLabel: 'Limited Series · 8 Episodes',
    title: 'The Velvet Alibi',
    tagline: 'Every cobblestone in Prague remembers who walked home alone.',
    synopsis:
      'A disgraced archivist is summoned back to the ministry after a ledger thought burned in 1978 surfaces in an estate auction, pulling him into a nocturnal maze of false confessions.',
    director: 'Tomasz Kowalski',
    cast: ['Matthias Schoenaerts', 'Lea Seydoux', 'Stellan Borg'],
    year: 2024,
    country: 'Czech Republic',
    durationLabel: '52m / ep',
    durationSeconds: 24,
    maturityRating: 'R',
    genres: ['Thriller & Noir', 'Drama'],
    quality: '4K HDR',
    audio: '5.1 Surround',
    audioTracks: [
      { code: 'en', label: 'English [Original]', channelFormat: '5.1 Surround' },
      { code: 'cs', label: 'Čeština', channelFormat: '5.1 Surround' },
      { code: 'fr', label: 'Français', channelFormat: '5.1 Surround' },
      { code: 'de', label: 'Deutsch', channelFormat: 'Stereo' },
    ],
    subtitleTracks: [
      { code: 'en-cc', label: 'English [CC]' },
      { code: 'cs', label: 'Čeština' },
      { code: 'fr', label: 'Français' },
      { code: 'de', label: 'Deutsch' },
    ],
    backdropUrl: '/src/assets/images/cinema_velvet_alibi_1795041007028.jpg',
    mediaFilename: 'velvet-alibi.mp4',
    featured: false,
    trendingRank: 2,
    viewCount: 248_900,
    popularityScore: 95,
    releaseStatus: 'new_episode',
  },
  {
    id: 'svalbard-echoes',
    mediaType: 'show',
    seasonsLabel: '1 Season · 6 Episodes',
    title: 'Echoes of Svalbard',
    tagline: 'Where the polar night meets ancient glacial memory.',
    synopsis:
      'Filmed over fourteen winter weeks aboard an ice-class research vessel, oceanographers map acoustic currents beneath the High Arctic shelf as the sea freezes around them.',
    director: 'Astrid Solberg',
    cast: ['Narrated by Tilda Swinton'],
    year: 2025,
    country: 'Norway',
    durationLabel: '48m / ep',
    durationSeconds: 24,
    maturityRating: 'G',
    genres: ['Documentary'],
    quality: '4K HDR',
    audio: 'Dolby Atmos',
    audioTracks: [
      { code: 'en', label: 'English [Original]', channelFormat: 'Dolby Atmos' },
      { code: 'no', label: 'Norsk', channelFormat: '5.1 Surround' },
      { code: 'sv', label: 'Svenska', channelFormat: 'Stereo' },
    ],
    subtitleTracks: [
      { code: 'en-cc', label: 'English [CC]' },
      { code: 'no', label: 'Norsk' },
      { code: 'sv', label: 'Svenska' },
      { code: 'es', label: 'Español' },
    ],
    backdropUrl: '/src/assets/images/cinema_svalbard_echoes_1795041007623.jpg',
    mediaFilename: 'svalbard-echoes.mp4',
    featured: false,
    trendingRank: 4,
    viewCount: 142_300,
    popularityScore: 91,
    releaseStatus: 'new_season',
  },
  {
    id: 'clockwork-harbor',
    mediaType: 'movie',
    title: 'Clockwork Harbor',
    tagline: 'A tide of brass sails, sea fog, and forgotten charts.',
    synopsis:
      'Young apprentice mapmaker Pippa discovers a wind-powered compass inside her grandfather’s lighthouse that points toward an island only visible when the evening bells ring.',
    director: 'Haruka Takahashi',
    cast: ['Saoirse Ronan', 'Bill Nighy', 'Jacob Tremblay'],
    year: 2024,
    country: 'Japan',
    durationLabel: '1h 42m',
    durationSeconds: 24,
    maturityRating: 'PG',
    genres: ['Animation', 'Family', 'Sci-Fi'],
    quality: '4K HDR',
    audio: 'Dolby Atmos',
    backdropUrl: '/src/assets/images/cinema_clockwork_harbor_1795041007667.jpg',
    mediaFilename: 'clockwork-harbor.mp4',
    featured: false,
    trendingRank: 3,
    viewCount: 185_600,
    popularityScore: 94,
  },
  {
    id: 'glass-horizon',
    mediaType: 'movie',
    title: 'Glass Horizon',
    tagline: 'Some houses are built to keep the storm out. Others trap it inside.',
    synopsis:
      'Over a fog-bound weekend at their father’s concrete cliffside residence, two estranged architects negotiate the future of his studio while buried correspondence comes to light.',
    director: 'Celine Moreau',
    cast: ['Rebecca Ferguson', 'Oscar Isaac', 'Charlotte Rampling'],
    year: 2025,
    country: 'France',
    durationLabel: '2h 04m',
    durationSeconds: 24,
    maturityRating: 'R',
    genres: ['Drama'],
    quality: '4K HDR',
    audio: '5.1 Surround',
    backdropUrl: '/src/assets/images/cinema_glass_horizon_1795041008067.jpg',
    mediaFilename: 'glass-horizon.mp4',
    featured: false,
    viewCount: 64_200,
    popularityScore: 78,
  },
  {
    id: 'iron-courier',
    mediaType: 'movie',
    title: 'Iron Courier',
    tagline: 'Four alpine passes. Zero radio contact.',
    synopsis:
      'Tasked with transporting an encrypted diplomatic drive across the Dolomites before midnight, a retired rally driver realizes every checkpoint along the border has been compromised.',
    director: 'Lukas Brenner',
    cast: ['Daniel Bruhl', 'Vicky Krieps', 'Nikolaj Coster-Waldau'],
    year: 2023,
    country: 'Germany',
    durationLabel: '1h 51m',
    durationSeconds: 24,
    maturityRating: 'R',
    genres: ['Thriller & Noir'],
    quality: '1080p HD',
    audio: 'Dolby Atmos',
    backdropUrl: '/src/assets/images/cinema_iron_courier_1795041009078.jpg',
    mediaFilename: 'iron-courier.mp4',
    featured: false,
    trendingRank: 5,
    viewCount: 79_500,
    popularityScore: 81,
  },
  {
    id: 'kyoto-solstice',
    mediaType: 'movie',
    title: 'Solstice in Kyoto',
    tagline: 'Autumn rain falls slowest on the things left unsaid.',
    synopsis:
      'A master restorer of antique paper screens spends one final rainy season teaching her apprentice the quiet craft of preserving family memory in a changing neighborhood.',
    director: 'Kenji Watanabe',
    cast: ['Sakura Ando', 'Hidetoshi Nishijima', 'Aoi Yu'],
    year: 2024,
    country: 'Japan',
    durationLabel: '1h 48m',
    durationSeconds: 24,
    maturityRating: 'PG',
    genres: ['Animation', 'Drama', 'Family'],
    quality: '4K HDR',
    audio: '5.1 Surround',
    audioTracks: [
      { code: 'ja', label: '日本語 [Original]', channelFormat: '5.1 Surround' },
      { code: 'en', label: 'English', channelFormat: '5.1 Surround' },
      { code: 'fr', label: 'Français', channelFormat: 'Stereo' },
    ],
    subtitleTracks: [
      { code: 'en', label: 'English' },
      { code: 'ja', label: '日本語 [CC]' },
      { code: 'fr', label: 'Français' },
      { code: 'es', label: 'Español' },
    ],
    backdropUrl: '/src/assets/images/cinema_kyoto_solstice_1795041009823.jpg',
    mediaFilename: 'kyoto-solstice.mp4',
    featured: false,
    viewCount: 84_100,
    popularityScore: 82,
  },
  {
    id: 'kepler-signal',
    mediaType: 'show',
    seasonsLabel: '2 Seasons · 16 Episodes',
    title: 'Signal from Kepler',
    tagline: 'Thirty-two dishes listening to a sky that finally answers.',
    synopsis:
      'At a high-altitude Atacama array, a graduate acoustician isolates a repeating harmonic pattern buried inside cosmic background noise—setting off a 72-hour international protocol.',
    director: 'Mateo Alvarez',
    cast: ['Gael Garcia Bernal', 'Jodie Comer', 'Mahershala Ali'],
    year: 2025,
    country: 'Chile',
    durationLabel: '56m / ep',
    durationSeconds: 24,
    maturityRating: 'PG-13',
    genres: ['Sci-Fi', 'Documentary'],
    quality: '4K HDR',
    audio: 'Dolby Atmos',
    audioTracks: [
      { code: 'es', label: 'Español [Original]', channelFormat: 'Dolby Atmos' },
      { code: 'en', label: 'English', channelFormat: 'Dolby Atmos' },
      { code: 'fr', label: 'Français', channelFormat: '5.1 Surround' },
    ],
    subtitleTracks: [
      { code: 'en', label: 'English' },
      { code: 'es-cc', label: 'Español [CC]' },
      { code: 'fr', label: 'Français' },
      { code: 'pt', label: 'Português' },
    ],
    backdropUrl: '/src/assets/images/cinema_kepler_signal_1795041009306.jpg',
    mediaFilename: 'kepler-signal.mp4',
    featured: false,
    viewCount: 164_800,
    popularityScore: 92,
    releaseStatus: 'new_season',
  },
];

export const UPCOMING_CATALOG: MediaItem[] = [
  {
    id: 'amber-observatory',
    mediaType: 'movie',
    title: 'The Amber Observatory',
    tagline: 'Every century, the mountain dome opens for a single night.',
    synopsis:
      'When two siblings spend winter break with their astronomer aunt atop a snowbound observatory, an antique brass telescope reveals signals from a wandering comet.',
    director: 'Nora Lindberg',
    cast: ['Mckenna Grace', 'Stellan Skarsgard', 'Kerry Condon'],
    year: 2026,
    country: 'Sweden',
    durationLabel: '1h 54m',
    durationSeconds: 0,
    maturityRating: 'PG',
    genres: ['Animation', 'Family', 'Sci-Fi'],
    quality: '4K HDR',
    audio: 'Dolby Atmos',
    backdropUrl: '/src/assets/images/cinema_amber_observatory_1795042658157.jpg',
    featured: false,
    isUpcoming: true,
    releaseDateLabel: 'Dec 12',
    releaseStatus: 'announcement',
  },
  {
    id: 'silent-fjord',
    mediaType: 'show',
    seasonsLabel: 'Limited Series · 6 Episodes',
    title: 'Silent Fjord',
    tagline: 'Still water keeps every secret until the thaw.',
    synopsis:
      'A maritime hydrologist returns to a remote western fjord to decommission a weather station, only to uncover decades of missing logs hidden inside the boathouse.',
    director: 'Joachim Solberg',
    cast: ['Anders Danielsen Lie', 'Alicia Vikander', 'Kristofer Hivju'],
    year: 2026,
    country: 'Norway',
    durationLabel: '54m / ep',
    durationSeconds: 0,
    maturityRating: 'PG-13',
    genres: ['Thriller & Noir', 'Drama'],
    quality: '4K HDR',
    audio: 'Dolby Atmos',
    backdropUrl: '/src/assets/images/cinema_silent_fjord_1795042658243.jpg',
    featured: false,
    isUpcoming: true,
    releaseDateLabel: 'Dec 28',
    releaseStatus: 'announcement',
  },
  {
    id: 'night-train-trieste',
    mediaType: 'movie',
    title: 'Night Train to Trieste',
    tagline: 'Four compartments. One missing courier before dawn.',
    synopsis:
      'Boarded onto a winter sleeper crossing the Julian Alps, a diplomat realizes the encrypted treaty briefcase handcuffed to his seat has been swapped during a fogbound stop.',
    director: 'Matteo Garrone',
    cast: ['Franz Rogowski', 'Alba Rohrwacher', 'Viggo Mortensen'],
    year: 2027,
    country: 'Italy',
    durationLabel: '2h 09m',
    durationSeconds: 0,
    maturityRating: 'R',
    genres: ['Thriller & Noir', 'Drama'],
    quality: '4K HDR',
    audio: '5.1 Surround',
    backdropUrl: '/src/assets/images/cinema_night_train_trieste_1795042659306.jpg',
    featured: false,
    isUpcoming: true,
    releaseDateLabel: 'Jan 15',
    releaseStatus: 'announcement',
  },
  {
    id: 'coral-cartographers',
    mediaType: 'show',
    seasonsLabel: '1 Season · 4 Episodes',
    title: 'Reef Cartographers',
    tagline: 'Charting the sunlit canyons beneath the Coral Sea.',
    synopsis:
      'Marine biologists and deep-sea pilots spend ninety days mapping untouched twilight coral arches with whisper-quiet submersibles and 8K low-light cinema optics.',
    director: 'Elena Vance',
    cast: ['Narrated by David Attenborough'],
    year: 2027,
    country: 'Australia',
    durationLabel: '50m / ep',
    durationSeconds: 0,
    maturityRating: 'G',
    genres: ['Documentary', 'Animation'],
    quality: '4K HDR',
    audio: 'Dolby Atmos',
    backdropUrl: '/src/assets/images/cinema_coral_cartographers_1795042659627.jpg',
    featured: false,
    isUpcoming: true,
    releaseDateLabel: 'Feb 03',
    releaseStatus: 'announcement',
  },
];

export const ALL_GENRES = [
  'All Titles',
  'Sci-Fi',
  'Thriller & Noir',
  'Drama',
  'Documentary',
  'Animation',
  'Family',
] as const;

export function getMediaById(id: string): MediaItem | undefined {
  return MEDIA_CATALOG.find((item) => item.id === id);
}

export function getAnyMediaById(id: string): MediaItem | undefined {
  return MEDIA_CATALOG.find((item) => item.id === id) ?? UPCOMING_CATALOG.find((item) => item.id === id);
}

export function resolveAudioTracks(item: MediaItem): AudioTrackOption[] {
  if (item.audioTracks && item.audioTracks.length > 0) {
    return item.audioTracks;
  }
  return [
    { code: 'en', label: 'English [Original]', channelFormat: item.audio },
    { code: 'es', label: 'Español', channelFormat: '5.1 Surround' },
    { code: 'fr', label: 'Français', channelFormat: '5.1 Surround' },
  ];
}

export const STUDIO_MEDIA_FILES: string[] = [
  'meridian-nine.mp4',
  'velvet-alibi.mp4',
  'svalbard-echoes.mp4',
  'clockwork-harbor.mp4',
  'glass-horizon.mp4',
  'iron-courier.mp4',
  'kyoto-solstice.mp4',
  'kepler-signal.mp4',
];

export const CURATED_BACKDROPS: { label: string; url: string }[] = MEDIA_CATALOG.map((m) => ({
  label: m.title,
  url: m.backdropUrl,
}));

export function resolveSubtitleTracks(item: MediaItem): SubtitleTrackOption[] {
  if (item.subtitleTracks && item.subtitleTracks.length > 0) {
    return item.subtitleTracks;
  }
  return [
    { code: 'en-cc', label: 'English [CC]' },
    { code: 'es', label: 'Español' },
    { code: 'fr', label: 'Français' },
  ];
}

export const SERIES_EPISODES: CatalogEpisode[] = [
  // The Velvet Alibi (Limited Series · Season 1)
  {
    id: 'va-s1e1',
    mediaId: 'velvet-alibi',
    seasonNumber: 1,
    episodeNumber: 1,
    title: 'The Burned Ledger',
    synopsis: 'When an estate auction lists a 1978 ministry ledger presumed destroyed, archivist Pavel Novak is pulled back into Prague’s night archive.',
    durationLabel: '52m',
    durationSeconds: 24,
    thumbnailUrl: '/src/assets/images/cinema_velvet_alibi_1795041007028.jpg',
    mediaFilename: 'velvet-alibi.mp4',
    introStartSec: 2,
    introEndSec: 7,
    recapEndSec: null,
  },
  {
    id: 'va-s1e2',
    mediaId: 'velvet-alibi',
    seasonNumber: 1,
    episodeNumber: 2,
    title: 'Cobblestones in Rain',
    synopsis: 'A coded margin note leads Pavel to a bookbinder along the Vltava who recognizes the handwriting of a vanished witness.',
    durationLabel: '50m',
    durationSeconds: 24,
    thumbnailUrl: '/src/assets/images/cinema_iron_courier_1795041009078.jpg',
    mediaFilename: 'iron-courier.mp4',
    recapEndSec: 3,
    introStartSec: 3,
    introEndSec: 8,
  },
  {
    id: 'va-s1e3',
    mediaId: 'velvet-alibi',
    seasonNumber: 1,
    episodeNumber: 3,
    title: 'Harbor Testimony',
    synopsis: 'Midnight recordings surface from an old river tug, forcing Pavel to confront the minister who signed his dismissal.',
    durationLabel: '54m',
    durationSeconds: 24,
    thumbnailUrl: '/src/assets/images/cinema_glass_horizon_1795041008067.jpg',
    mediaFilename: 'glass-horizon.mp4',
    recapEndSec: 3,
    introStartSec: 3,
    introEndSec: 8,
  },
  {
    id: 'va-s1e4',
    mediaId: 'velvet-alibi',
    seasonNumber: 1,
    episodeNumber: 4,
    title: 'Velvet Alibi',
    synopsis: 'As dawn fog closes over Charles Bridge, Pavel must decide whether to release the final dossier before the couriers vanish.',
    durationLabel: '58m',
    durationSeconds: 24,
    thumbnailUrl: '/src/assets/images/cinema_velvet_alibi_1795041007028.jpg',
    mediaFilename: 'velvet-alibi.mp4',
    recapEndSec: 3,
    introStartSec: 3,
    introEndSec: 8,
  },

  // Echoes of Svalbard (1 Season)
  {
    id: 'se-s1e1',
    mediaId: 'svalbard-echoes',
    seasonNumber: 1,
    episodeNumber: 1,
    title: 'First Freeze',
    synopsis: 'Crew aboard the ice-class vessel Nordis drop hydrophones into the widening fjords before polar night settles over Spitsbergen.',
    durationLabel: '48m',
    durationSeconds: 24,
    thumbnailUrl: '/src/assets/images/cinema_svalbard_echoes_1795041007623.jpg',
    mediaFilename: 'svalbard-echoes.mp4',
    introStartSec: 1,
    introEndSec: 6,
    recapEndSec: null,
  },
  {
    id: 'se-s1e2',
    mediaId: 'svalbard-echoes',
    seasonNumber: 1,
    episodeNumber: 2,
    title: 'Sub-Glacial Choir',
    synopsis: 'Deep acoustic arrays capture rhythmic ice fracturing miles below the glacier shelf, revealing uncharted thermal currents.',
    durationLabel: '46m',
    durationSeconds: 24,
    thumbnailUrl: '/src/assets/images/cinema_meridian_nine_1795041005320.jpg',
    mediaFilename: 'meridian-nine.mp4',
    recapEndSec: 3,
    introStartSec: 3,
    introEndSec: 7,
  },
  {
    id: 'se-s1e3',
    mediaId: 'svalbard-echoes',
    seasonNumber: 1,
    episodeNumber: 3,
    title: 'Return of the Sun',
    synopsis: 'After fourteen weeks in darkness, the research team retrieves the final data buoys just as the first violet light crests the ridge.',
    durationLabel: '51m',
    durationSeconds: 24,
    thumbnailUrl: '/src/assets/images/cinema_svalbard_echoes_1795041007623.jpg',
    mediaFilename: 'svalbard-echoes.mp4',
    recapEndSec: 3,
    introStartSec: 3,
    introEndSec: 7,
  },

  // Signal from Kepler (2 Seasons)
  {
    id: 'ks-s1e1',
    mediaId: 'kepler-signal',
    seasonNumber: 1,
    episodeNumber: 1,
    title: 'Array Zero',
    synopsis: 'At 5,000 meters in the Atacama desert, acoustician Lucia Morales isolates a repeating harmonic tone buried in cosmic background noise.',
    durationLabel: '55m',
    durationSeconds: 24,
    thumbnailUrl: '/src/assets/images/cinema_kepler_signal_1795041009306.jpg',
    mediaFilename: 'kepler-signal.mp4',
    introStartSec: 2,
    introEndSec: 7,
    recapEndSec: null,
  },
  {
    id: 'ks-s1e2',
    mediaId: 'kepler-signal',
    seasonNumber: 1,
    episodeNumber: 2,
    title: 'Seventy-Two Hours',
    synopsis: 'International verification teams race against the Earth’s rotation to lock onto the Kepler quadrant before signal horizon loss.',
    durationLabel: '57m',
    durationSeconds: 24,
    thumbnailUrl: '/src/assets/images/cinema_meridian_nine_1795041005320.jpg',
    mediaFilename: 'meridian-nine.mp4',
    recapEndSec: 3,
    introStartSec: 3,
    introEndSec: 8,
  },
  {
    id: 'ks-s2e1',
    mediaId: 'kepler-signal',
    seasonNumber: 2,
    episodeNumber: 1,
    title: 'Second Harmonic',
    synopsis: 'Six months after the silence protocol, a southern hemisphere telescope confirms the pulse carries a deliberate prime-number cadence.',
    durationLabel: '56m',
    durationSeconds: 24,
    thumbnailUrl: '/src/assets/images/cinema_kepler_signal_1795041009306.jpg',
    mediaFilename: 'kepler-signal.mp4',
    recapEndSec: 3,
    introStartSec: 3,
    introEndSec: 8,
  },
  {
    id: 'ks-s2e2',
    mediaId: 'kepler-signal',
    seasonNumber: 2,
    episodeNumber: 2,
    title: 'Quiet Meridian',
    synopsis: 'Lucia and the UN telemetry council debate whether to broadcast a narrow-band response during the next conjunction window.',
    durationLabel: '59m',
    durationSeconds: 24,
    thumbnailUrl: '/src/assets/images/cinema_clockwork_harbor_1795041007667.jpg',
    mediaFilename: 'clockwork-harbor.mp4',
    recapEndSec: 3,
    introStartSec: 3,
    introEndSec: 8,
  },
];

export function getBuiltInEpisodesForMedia(mediaId: string): CatalogEpisode[] {
  return SERIES_EPISODES.filter((ep) => ep.mediaId === mediaId).sort(
    (a, b) => a.seasonNumber - b.seasonNumber || a.episodeNumber - b.episodeNumber
  );
}

// Indexed token relevance scoring & multi-facet filter engine for CMS catalog browse
export function scoreAndFilterCatalog(
  items: MediaItem[],
  options: {
    genre?: string;
    mediaType?: string;
    country?: string;
    year?: string;
    releaseStatus?: string;
    sort?: CatalogSort;
    query?: string;
  }
): MediaItem[] {
  const genre = options.genre?.trim() || 'All Titles';
  const mediaType = options.mediaType?.trim() || 'all';
  const country = options.country?.trim() || 'all';
  const yearFilter = options.year?.trim() || 'all';
  const statusFilter = options.releaseStatus?.trim() || 'all';
  const sortMode: CatalogSort =
    options.sort === 'popular' || options.sort === 'newest' || options.sort === 'title' ? options.sort : 'featured';
  const rawQuery = options.query?.trim().toLowerCase() || '';
  const tokens = rawQuery ? rawQuery.split(/\s+/).filter(Boolean) : [];

  const parsedYear = yearFilter !== 'all' && yearFilter !== 'older' ? Number.parseInt(yearFilter, 10) : NaN;

  const scored: { item: MediaItem; score: number }[] = [];

  for (const item of items) {
    if (genre !== 'All Titles' && !item.genres.includes(genre)) continue;
    if ((mediaType === 'movie' || mediaType === 'show') && item.mediaType !== mediaType) continue;
    if (country !== 'all' && item.country.toLowerCase() !== country.toLowerCase()) continue;

    if (yearFilter === 'older') {
      if (item.year > 2023) continue;
    } else if (Number.isFinite(parsedYear)) {
      if (item.year !== parsedYear) continue;
    }

    if (statusFilter === 'upcoming') {
      if (!item.isUpcoming) continue;
    } else if (statusFilter !== 'all') {
      if (item.releaseStatus !== statusFilter) continue;
    }

    if (tokens.length === 0) {
      scored.push({ item, score: 0 });
      continue;
    }

    const titleLower = item.title.toLowerCase();
    const directorLower = item.director.toLowerCase();
    const castLower = item.cast.join(' ').toLowerCase();
    const genresLower = item.genres.join(' ').toLowerCase();
    const countryLower = item.country.toLowerCase();
    const synopsisLower = item.synopsis.toLowerCase();

    let totalScore = 0;
    let allTokensMatched = true;

    for (const token of tokens) {
      let tokenScore = 0;
      if (titleLower === rawQuery) tokenScore += 120;
      else if (titleLower.startsWith(token)) tokenScore += 60;
      else if (titleLower.includes(token)) tokenScore += 40;

      if (directorLower.includes(token)) tokenScore += 25;
      if (castLower.includes(token)) tokenScore += 20;
      if (genresLower.includes(token)) tokenScore += 18;
      if (countryLower.includes(token)) tokenScore += 15;
      if (synopsisLower.includes(token)) tokenScore += 8;

      if (tokenScore === 0) {
        allTokensMatched = false;
        break;
      }
      totalScore += tokenScore;
    }

    if (allTokensMatched) {
      scored.push({ item, score: totalScore });
    }
  }

  return scored
    .sort((a, b) => {
      if (tokens.length > 0 && b.score !== a.score) {
        return b.score - a.score;
      }
      if (sortMode === 'popular') {
        return (
          (b.item.popularityScore ?? 0) - (a.item.popularityScore ?? 0) ||
          (b.item.viewCount ?? 0) - (a.item.viewCount ?? 0)
        );
      }
      if (sortMode === 'newest') {
        return (
          b.item.year - a.item.year ||
          (b.item.popularityScore ?? 0) - (a.item.popularityScore ?? 0)
        );
      }
      if (sortMode === 'title') {
        return a.item.title.localeCompare(b.item.title);
      }
      return (
        Number(b.item.featured) - Number(a.item.featured) ||
        (b.item.popularityScore ?? 0) - (a.item.popularityScore ?? 0) ||
        b.item.year - a.item.year
      );
    })
    .map((entry) => entry.item);
}

export interface CatalogChapter {
  id: string;
  title: string;
  startSec: number;
  description?: string;
}

export const MEDIA_CHAPTERS: Record<string, CatalogChapter[]> = {
  'meridian-nine': [
    { id: 'm9-1', title: 'Orbital Watch', startSec: 0, description: 'Routine telemetry shift above the Pacific.' },
    { id: 'm9-2', title: 'The Gravity Anomaly', startSec: 5, description: 'Sensors detect an unscheduled pulse.' },
    { id: 'm9-3', title: 'Signal Decode', startSec: 11, description: 'Mara isolates the repeating frequency.' },
    { id: 'm9-4', title: 'Power Window', startSec: 18, description: 'Final transmission before eclipse.' },
  ],
  'velvet-alibi': [
    { id: 'va-1', title: 'Harbor Prologue', startSec: 0, description: 'Rain-soaked docks at midnight.' },
    { id: 'va-2', title: 'The Missing Ledger', startSec: 6, description: 'A coded notebook surfaces.' },
    { id: 'va-3', title: 'Alibi Unravels', startSec: 13, description: 'Witness accounts contradict the timeline.' },
    { id: 'va-4', title: 'Closing Gambit', startSec: 19, description: 'Showdown beneath the pier lights.' },
  ],
  'svalbard-echoes': [
    { id: 'se-1', title: 'Polar Dusk', startSec: 0, description: 'Arrival at the arctic seed vault.' },
    { id: 'se-2', title: 'Sub-Zero Trace', startSec: 6, description: 'Ice cores reveal a buried signal.' },
    { id: 'se-3', title: 'Whiteout', startSec: 14, description: 'Storm knocks out the outer relay.' },
    { id: 'se-4', title: 'First Dawn', startSec: 20, description: 'Broadcast reaches the mainland.' },
  ],
  'kepler-signal': [
    { id: 'ks-1', title: 'Deep Array', startSec: 0, description: 'Night calibration in the Atacama desert.' },
    { id: 'ks-2', title: 'Echo Confirmed', startSec: 6, description: 'Three observatories lock the bearing.' },
    { id: 'ks-3', title: 'Silent Protocol', startSec: 13, description: 'Debate over how to answer.' },
    { id: 'ks-4', title: 'Horizon Vector', startSec: 19, description: 'The return ping arrives.' },
  ],
  'clockwork-harbor': [
    { id: 'ch-1', title: 'Morning Tide', startSec: 0, description: 'The brass port wakes up.' },
    { id: 'ch-2', title: 'Lantern Map', startSec: 6, description: 'Discovering the sunken compass.' },
    { id: 'ch-3', title: 'Submarine Launch', startSec: 13, description: 'Diving beneath the lighthouse reef.' },
    { id: 'ch-4', title: 'Harbor Homecoming', startSec: 19, description: 'The beacon shines again.' },
  ],
};

export function getChaptersForMedia(mediaId: string, durationSeconds: number): CatalogChapter[] {
  const safeDuration = Math.max(12, Math.round(durationSeconds || 24));
  const seeded = MEDIA_CHAPTERS[mediaId];
  if (seeded && seeded.length > 0) {
    return seeded.map((ch) => ({
      ...ch,
      startSec: Math.min(safeDuration - 1, Math.max(0, ch.startSec)),
    }));
  }
  const quarter = Math.floor(safeDuration / 4);
  return [
    { id: `${mediaId}-ch-1`, title: 'Opening Scene', startSec: 0 },
    { id: `${mediaId}-ch-2`, title: 'Act I · Inciting Moment', startSec: Math.max(1, quarter) },
    { id: `${mediaId}-ch-3`, title: 'Act II · Turning Point', startSec: Math.max(2, quarter * 2) },
    { id: `${mediaId}-ch-4`, title: 'Finale & Resolution', startSec: Math.max(3, quarter * 3) },
  ];
}
