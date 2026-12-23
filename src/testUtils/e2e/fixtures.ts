export const e2eIds = {
  placeholderHomeOrganizationId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
  organizationId: "11111111-1111-4111-8111-111111111111",
  eventTypeId: "22222222-2222-4222-8222-222222222222",
  setId: "33333333-3333-4333-8333-333333333333",
  fullBandSectionTypeId: "44444444-4444-4444-8444-444444444444",
  prayerSectionTypeId: "55555555-5555-4555-8555-555555555555",
  songDetailDesktopSectionTypeId: "16161616-1616-4616-8616-161616161616",
  songDetailMobileSectionTypeId: "17171717-1717-4717-8717-171717171717",
  fullBandSectionId: "66666666-6666-4666-8666-666666666666",
  prayerSectionId: "77777777-7777-4777-8777-777777777777",
  songDetailDesktopSectionId: "18181818-1818-4818-8818-181818181818",
  songDetailMobileSectionId: "19191919-1919-4919-8919-191919191919",
  firstSongId: "88888888-8888-4888-8888-888888888888",
  secondSongId: "99999999-9999-4999-8999-999999999999",
  addSongToSetDesktopSongId: "12121212-1212-4121-8121-121212121212",
  addSongToSetMobileSongId: "13131313-1313-4131-8131-131313131313",
  addSongToSetFromSongDetailDesktopSongId:
    "14141414-1414-4414-8414-141414141414",
  addSongToSetFromSongDetailMobileSongId:
    "15151515-1515-4515-8515-151515151515",
  songDetailDesktopAnchorSongId: "1c1c1c1c-1c1c-4c1c-8c1c-1c1c1c1c1c1c",
  songDetailMobileAnchorSongId: "1d1d1d1d-1d1d-4d1d-8d1d-1d1d1d1d1d1d",
  tagId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  resourceId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  firstSetSectionSongId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  secondSetSectionSongId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
  songDetailDesktopSetSectionSongId: "1a1a1a1a-1a1a-4a1a-8a1a-1a1a1a1a1a1a",
  songDetailMobileSetSectionSongId: "1b1b1b1b-1b1b-4b1b-8b1b-1b1b1b1b1b1b",
} as const;

export const e2eData = {
  placeholderHomeOrganization: {
    name: "Stoneway",
    slug: "stoneway",
  },
  organization: {
    name: "E2E Stoneway",
    slug: "e2e-stoneway",
  },
  set: {
    date: "2099-06-06",
    notes: "E2E set notes for the Sunday gathering.",
    addSongToSet: {
      desktopSong: {
        name: "E2E Set Detail Anthem",
        preferredKey: "a",
        notes: "Available for set-detail add-song coverage.",
      },
      mobileSong: {
        name: "E2E Set Detail Chorus",
        preferredKey: "e",
        notes: "Available for mobile set-detail add-song coverage.",
      },
      key: "d",
      notes: "Bring in the band after the first chorus.",
    },
  },
  eventType: {
    name: "E2E Sunday Gathering",
  },
  sectionTypes: {
    fullBand: "E2E Full Band",
    prayer: "E2E Prayer",
    songDetailDesktop: "E2E Song Detail Desktop",
    songDetailMobile: "E2E Song Detail Mobile",
  },
  songs: {
    first: {
      name: "E2E Anchored Hymn",
      notes: "Start lightly before the bridge.",
      setNotes: "Capo 2 for the opener.",
    },
    second: {
      name: "E2E Mercy Chorus",
      notes: "Keep the final chorus down.",
      setNotes: "Keys lead into prayer.",
    },
    songDetailDesktopAnchor: {
      name: "E2E Song Detail Desktop Anchor",
      notes: "Existing song for desktop song detail add-to-set positioning.",
      setNotes: "Desktop anchor song notes.",
    },
    songDetailMobileAnchor: {
      name: "E2E Song Detail Mobile Anchor",
      notes: "Existing song for mobile song detail add-to-set positioning.",
      setNotes: "Mobile anchor song notes.",
    },
    addSongToSetFromSongDetailDesktop: {
      name: "E2E Song Detail Add Desktop",
      notes: "Unused desktop song for add-to-set coverage.",
      preferredKey: "a",
      setNotes: "Desktop song detail add-to-set notes.",
    },
    addSongToSetFromSongDetailMobile: {
      name: "E2E Song Detail Add Mobile",
      notes: "Unused mobile song for add-to-set coverage.",
      preferredKey: "b_flat",
      setNotes: "Mobile song detail add-to-set notes.",
    },
  },
  tag: {
    tag: "E2E Grace",
  },
  resource: {
    title: "E2E Chart",
    url: "https://example.com/e2e-chart",
  },
  resourceLifecycle: {
    host: "resource-lifecycle.invalid",
    desktop: {
      createTitle: "E2E Desktop Lifecycle Chart",
      updatedTitle: "E2E Desktop Lifecycle Chart Updated",
      url: "https://resource-lifecycle.invalid/desktop",
    },
    mobile: {
      createTitle: "E2E Mobile Lifecycle Chart",
      updatedTitle: "E2E Mobile Lifecycle Chart Updated",
      url: "https://resource-lifecycle.invalid/mobile",
    },
  },
} as const;

/**
 * An organization the signed-in user does not belong to. Nothing in it should
 * ever be visible to them, or change because of them.
 */
export const e2eOtherOrganization = {
  id: "20202020-2020-4020-8020-202020202020",
  name: "E2E Riverside",
  slug: "e2e-riverside",
  admin: {
    id: "user_e2e_riverside_admin",
    email: "e2e-riverside-admin@example.com",
    firstName: "Riverside",
    lastName: "Admin",
  },
  eventType: {
    id: "21212121-2121-4121-8121-212121212121",
    name: "E2E Riverside Evening",
  },
  sectionTypes: {
    opening: {
      id: "22222222-0001-4222-8222-222222222222",
      name: "E2E Riverside Opening",
    },
    closing: {
      id: "22222222-0002-4222-8222-222222222222",
      name: "E2E Riverside Closing",
    },
  },
  set: {
    id: "23232323-2323-4323-8323-232323232323",
    date: "2099-07-04",
    notes: "E2E Riverside private set notes.",
  },
  pastSet: {
    id: "24242424-2424-4424-8424-242424242424",
    date: "2020-01-05",
    notes: "E2E Riverside private past set notes.",
  },
  sections: {
    opening: { id: "25252525-0001-4525-8525-252525252525" },
    closing: { id: "25252525-0002-4525-8525-252525252525" },
    past: { id: "25252525-0003-4525-8525-252525252525" },
  },
  songs: {
    first: {
      id: "26262626-0001-4626-8626-262626262626",
      name: "E2E Riverside Processional",
      notes: "E2E Riverside private song notes.",
    },
    second: {
      id: "26262626-0002-4626-8626-262626262626",
      name: "E2E Riverside Refrain",
      notes: "E2E Riverside second song notes.",
    },
    /** In no set, so nothing but permissions keeps it from being deleted. */
    unused: {
      id: "26262626-0003-4626-8626-262626262626",
      name: "E2E Riverside Unused Song",
      notes: "E2E Riverside unused song notes.",
    },
  },
  setSectionSongs: {
    first: { id: "27272727-0001-4727-8727-272727272727" },
    second: { id: "27272727-0002-4727-8727-272727272727" },
    past: { id: "27272727-0003-4727-8727-272727272727" },
  },
  tag: {
    id: "28282828-2828-4828-8828-282828282828",
    tag: "E2E Riverside Tag",
  },
  resource: {
    id: "29292929-2929-4929-8929-292929292929",
    title: "E2E Riverside Chart",
    url: "https://example.com/e2e-riverside-chart",
  },
} as const;
