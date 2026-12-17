// Single registry for bootstrap capabilities and searchable platforms.
export const PLATFORMS = [
  {id: 'bilibili', label: 'Bilibili Live', state: 'available'},
  {
    id: 'youtube',
    label: 'YouTube Live',
    state: 'available',
    mode: 'web',
    requiresApiKey: false,
    requiresLogin: false,
    requiresCookie: false
  },
  {
    id: 'twitch',
    label: 'Twitch',
    state: 'available',
    mode: 'anonymous-irc',
    requiresLogin: false
  },
  {id: 'douyin', label: 'Douyin Live', state: 'available'},
  {
    id: 'tiktok',
    label: 'TikTok Live',
    state: 'available',
    mode: 'local-webcast',
    unofficial: true,
    requiresLogin: false,
    requiresPaidService: false
  },
  {
    id: 'kick',
    label: 'Kick',
    state: 'available',
    mode: 'anonymous-centrifugo',
    unofficial: true,
    requiresLogin: false,
    requiresApiKey: false,
    requiresPaidService: false,
    requiresBrowser: false,
    events: ['chat', 'emote', 'gift', 'membership']
  },
  {
    id: 'kuaishou',
    label: 'Kuaishou Live',
    // Preview: parsing/UI/storage/AI/monitoring are integrated, but
    // live H5 collection is disabled until written permission is
    // recorded. Never advertise this as a released platform.
    state: 'preview',
    mode: 'anonymous-h5',
    unofficial: true,
    authorizationRequired: true,
    captureEnabled: false,
    requiresLogin: false,
    requiresApiKey: false,
    requiresPaidService: false,
    requiresBrowser: false,
    events: ['chat'],
    gifts: 'not-observed',
    likes: 'not-observed'
  }
];

export const HISTORY_PLATFORMS = PLATFORMS.filter(p => p.state === 'available').map(p => p.id);
