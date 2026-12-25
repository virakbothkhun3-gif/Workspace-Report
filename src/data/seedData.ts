import {
  InstallerReportRecord,
  LiveTerminal,
  MasterLists,
  PosWorkspaceState,
  UatTerminal,
  VendorInfo,
  ZoneScheduleRecord,
} from '../types/pos';
import { getMonthLabelFromIso } from '../utils/uatHelpers';
import {
  findStaffDirectoryEntry,
  INITIAL_BRANCH_ENTRIES,
  INITIAL_INSTALL_BY_ENTRIES,
  INITIAL_STAFF_NAMES,
  STAFF_DIRECTORY,
} from './staffDirectory';

function isoDaysAgo(days: number): string {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function isoDaysOffset(offsetDays: number): string {
  return isoDaysAgo(-offsetDays);
}

export const LEGACY_PLACEHOLDER_ZONE_LEADS = [
  'Zone 1 — Central Phnom Penh',
  'Zone 2 — North & Toul Kork',
  'Zone 3 — South & Chbar Ampov',
  'Zone 4 — West & Chaom Chau',
  'Zone 5 — Provincial Branches',
];

export const INITIAL_MASTER_LISTS: MasterLists = {
  systemTeam: [
    'Odoo POS',
    'Loyverse POS',
    'iPOS Cambodia',
    'SambaPOS',
    'KiotViet POS',
    'CukCuk POS',
    'Sunmi Cloud POS',
    'POS365',
    'Fabi POS',
    'Micros Simphony',
    'Infrasys Cloud',
    'Epoint POS',
    'Comanche PMS',
    'Aloha NCR',
    'ZiiPOS',
    'BonaPOS',
    'VenderPro KH',
    'BlueDot Retail',
    'QuickPOS Enterprise',
    'SmartBiz POS',
    'DineFlow POS',
    'PayLink Native',
  ],
  installBy: INITIAL_INSTALL_BY_ENTRIES,
  zoneLead: [
    'OEUNG Yongchhy',
    'LENG Rothana',
    'MANN Vanna',
    'NGET Monioudom',
    'KHUN Virakboth',
  ],
  posTestStatus: [
    'Pending Integration',
    'API Testing',
    'UAT Passed',
    'Awaiting Merchant',
    'SDK Debug',
    'Firmware Check',
    'Returned to Stock',
  ],
  integrationMethod: [
    'Local USB / Serial',
    'Cloud Webhook API',
    'TCP/IP Socket',
    'REST API v2',
    'ECR Bridge SDK',
    'QR Dynamic Push',
  ],
  merchantType: [
    'F&B / Restaurant',
    'Cafe & Bakery',
    'Minimart / Retail',
    'Supermarket',
    'Pharmacy & Clinic',
    'Hotel & Hospitality',
    'Fashion & Lifestyle',
    'Electronics',
  ],
  posType: [
    'Wizar POS Q2_USB',
    'Wizar POS Q2 Pro',
    'Wizar POS Q2_V2',
    'Wizar POS Q2P',
  ],
  liveStatus: ['LIVE', 'PENDING', 'INACTIVE'],
  branches: INITIAL_BRANCH_ENTRIES,
};

export const INITIAL_VENDORS: VendorInfo[] = [
  {
    id: 'v-01',
    vendorName: 'Odoo POS',
    qd6Support: 'Working',
    q2ProSupport: 'Working',
    readinessStatus: 'Ready',
    contactPerson: 'Sovannarith Tea',
    contactNumber: '+855 12 480 219',
    terminalSupport: 'Q2_USB, Q2 Pro, Q2P',
    integrationMethod: 'REST API v2',
  },
  {
    id: 'v-02',
    vendorName: 'Loyverse POS',
    qd6Support: 'Working',
    q2ProSupport: 'Working',
    readinessStatus: 'Ready',
    contactPerson: 'Kosal Nhem',
    contactNumber: '+855 17 892 441',
    terminalSupport: 'Q2 Pro, Q2_V2',
    integrationMethod: 'Cloud Webhook API',
  },
  {
    id: 'v-03',
    vendorName: 'iPOS Cambodia',
    qd6Support: 'Working',
    q2ProSupport: 'Working',
    readinessStatus: 'Ready',
    contactPerson: 'Channa Ly',
    contactNumber: '+855 92 615 008',
    terminalSupport: 'Q2_USB, Q2 Pro, Q2_V2',
    integrationMethod: 'ECR Bridge SDK',
  },
  {
    id: 'v-04',
    vendorName: 'SambaPOS',
    qd6Support: 'Working',
    q2ProSupport: 'Not working',
    readinessStatus: 'In Progress',
    contactPerson: 'Davit Sun',
    contactNumber: '+855 89 310 772',
    terminalSupport: 'Q2_USB',
    integrationMethod: 'Local USB / Serial',
  },
  {
    id: 'v-05',
    vendorName: 'KiotViet POS',
    qd6Support: 'Working',
    q2ProSupport: 'Working',
    readinessStatus: 'Ready',
    contactPerson: 'Minh Tuan',
    contactNumber: '+855 77 504 118',
    terminalSupport: 'Q2_USB, Q2 Pro',
    integrationMethod: 'Cloud Webhook API',
  },
  {
    id: 'v-06',
    vendorName: 'CukCuk POS',
    qd6Support: 'Working',
    q2ProSupport: 'Working',
    readinessStatus: 'Ready',
    contactPerson: 'Rithy Sok',
    contactNumber: '+855 16 204 883',
    terminalSupport: 'Q2 Pro, Q2P',
    integrationMethod: 'REST API v2',
  },
  {
    id: 'v-07',
    vendorName: 'Sunmi Cloud POS',
    qd6Support: 'Working',
    q2ProSupport: 'Working',
    readinessStatus: 'Ready',
    contactPerson: 'Panha Pich',
    contactNumber: '+855 10 932 510',
    terminalSupport: 'Q2 Pro, Q2_V2, Q2P',
    integrationMethod: 'Cloud Webhook API',
  },
  {
    id: 'v-08',
    vendorName: 'POS365',
    qd6Support: 'Working',
    q2ProSupport: 'Not working',
    readinessStatus: 'In Progress',
    contactPerson: '',
    contactNumber: '',
    terminalSupport: 'Q2_USB, Q2_V2',
    integrationMethod: 'Local USB / Serial',
  },
  {
    id: 'v-09',
    vendorName: 'Fabi POS',
    qd6Support: 'Working',
    q2ProSupport: 'Working',
    readinessStatus: 'Ready',
    contactPerson: 'Vuthy Prak',
    contactNumber: '+855 15 628 334',
    terminalSupport: 'Q2_USB, Q2 Pro',
    integrationMethod: 'TCP/IP Socket',
  },
  {
    id: 'v-10',
    vendorName: 'Micros Simphony',
    qd6Support: 'Working',
    q2ProSupport: 'Working',
    readinessStatus: 'Ready',
    contactPerson: 'Narin Ouk',
    contactNumber: '+855 12 778 905',
    terminalSupport: 'Q2_USB, Q2 Pro, Q2P',
    integrationMethod: 'TCP/IP Socket',
  },
  {
    id: 'v-11',
    vendorName: 'Infrasys Cloud',
    qd6Support: 'Working',
    q2ProSupport: 'Working',
    readinessStatus: 'Ready',
    contactPerson: 'Sreynoch Mao',
    contactNumber: '+855 85 412 690',
    terminalSupport: 'Q2 Pro, Q2P',
    integrationMethod: 'REST API v2',
  },
  {
    id: 'v-12',
    vendorName: 'Epoint POS',
    qd6Support: 'Working',
    q2ProSupport: 'Not working',
    readinessStatus: 'In Progress',
    contactPerson: 'Bopha Chhim',
    contactNumber: '',
    terminalSupport: 'Q2_USB',
    integrationMethod: 'Local USB / Serial',
  },
  {
    id: 'v-13',
    vendorName: 'Comanche PMS',
    qd6Support: 'Working',
    q2ProSupport: 'Working',
    readinessStatus: 'Ready',
    contactPerson: 'Khema Chea',
    contactNumber: '+855 11 239 841',
    terminalSupport: 'Q2_USB, Q2 Pro',
    integrationMethod: 'TCP/IP Socket',
  },
  {
    id: 'v-14',
    vendorName: 'Aloha NCR',
    qd6Support: 'Working',
    q2ProSupport: 'Not working',
    readinessStatus: 'In Progress',
    contactPerson: '',
    contactNumber: '',
    terminalSupport: 'Q2_USB',
    integrationMethod: 'ECR Bridge SDK',
  },
  {
    id: 'v-15',
    vendorName: 'ZiiPOS',
    qd6Support: 'Working',
    q2ProSupport: 'Working',
    readinessStatus: 'Ready',
    contactPerson: 'Tola Vong',
    contactNumber: '+855 93 517 204',
    terminalSupport: 'Q2 Pro, Q2_V2',
    integrationMethod: 'Cloud Webhook API',
  },
  {
    id: 'v-16',
    vendorName: 'BonaPOS',
    qd6Support: 'Working',
    q2ProSupport: 'Working',
    readinessStatus: 'Ready',
    contactPerson: 'Sopheak Kong',
    contactNumber: '+855 86 301 992',
    terminalSupport: 'Q2_USB, Q2 Pro, Q2P',
    integrationMethod: 'ECR Bridge SDK',
  },
  {
    id: 'v-17',
    vendorName: 'VenderPro KH',
    qd6Support: 'Working',
    q2ProSupport: 'Not working',
    readinessStatus: 'In Progress',
    contactPerson: 'Raksa Touch',
    contactNumber: '+855 96 442 187',
    terminalSupport: 'Q2_USB, Q2_V2',
    integrationMethod: 'Local USB / Serial',
  },
  {
    id: 'v-18',
    vendorName: 'BlueDot Retail',
    qd6Support: 'Working',
    q2ProSupport: 'Working',
    readinessStatus: 'Ready',
    contactPerson: 'Makarah Nguon',
    contactNumber: '+855 70 815 430',
    terminalSupport: 'Q2 Pro, Q2P',
    integrationMethod: 'REST API v2',
  },
  {
    id: 'v-19',
    vendorName: 'QuickPOS Enterprise',
    qd6Support: 'Working',
    q2ProSupport: 'Working',
    readinessStatus: 'Ready',
    contactPerson: 'Pheakdey Ros',
    contactNumber: '+855 12 653 209',
    terminalSupport: 'Q2_USB, Q2 Pro, Q2_V2',
    integrationMethod: 'QR Dynamic Push',
  },
  {
    id: 'v-20',
    vendorName: 'SmartBiz POS',
    qd6Support: 'Working',
    q2ProSupport: 'Not working',
    readinessStatus: 'In Progress',
    contactPerson: '',
    contactNumber: '+855 95 771 032',
    terminalSupport: 'Q2_USB',
    integrationMethod: 'Local USB / Serial',
  },
  {
    id: 'v-21',
    vendorName: 'DineFlow POS',
    qd6Support: 'Working',
    q2ProSupport: 'Working',
    readinessStatus: 'Ready',
    contactPerson: 'Lida Kheng',
    contactNumber: '+855 78 220 914',
    terminalSupport: 'Q2 Pro, Q2_V2, Q2P',
    integrationMethod: 'Cloud Webhook API',
  },
  {
    id: 'v-22',
    vendorName: 'PayLink Native',
    qd6Support: 'Working',
    q2ProSupport: 'Working',
    readinessStatus: 'Ready',
    contactPerson: 'Sarith Prom',
    contactNumber: '+855 12 908 471',
    terminalSupport: 'Q2_USB, Q2 Pro, Q2_V2, Q2P',
    integrationMethod: 'ECR Bridge SDK',
  },
];

const OUTLET_PREFIXES = [
  'Brown Coffee',
  'Tube Coffee',
  'Amazon Cafe',
  'Koi The',
  'Lucky Supermarket',
  'Chip Mong Retail',
  'Aeon MaxValu',
  'Circle K',
  '7-Eleven KH',
  'Malis Dining',
  'Bayon Bakery',
  'Phnom Penh Mart',
  'U-Care Pharmacy',
  'Pharmacie de la Gare',
  'Toul Kork Bistro',
  'BKK1 Craft Kitchen',
  'Angkor Market',
  'Siem Reap Lounge',
  'Sihanouk Seaside Grill',
  'Battambang Corner',
  'Kandal Fresh Mart',
  'StarMart Express',
  'Golden Crown Hotel',
  'Park Cafe',
];

const BRANCH_SUFFIXES = [
  'BKK1',
  'Toul Kork',
  'Riverside',
  'Russian Market',
  'Sen Sok',
  'Chbar Ampov',
  'Meanchey',
  'Daun Penh',
  'Olympic',
  'Koh Pich',
  'Central Branch',
  'Flagship',
  'Express #2',
  'Plaza Unit',
  'Boulevard',
  'Airport Road',
];

const TESTING_REASONS = [
  'New ECR USB Integration',
  'Dynamic QR Payload Check',
  'Dual-Screen Receipt Sync',
  'Webhook Timeout Fix',
  'Multi-Currency Settlement',
  'SDK v3.4 Upgrade Test',
  'Offline Retry Verification',
];

function generateSeedUatTerminals(): UatTerminal[] {
  // Exact counts required:
  // Total = 141
  // Returned = 7  -> Pending Development = 134
  // Missing Install Date (not returned) = 56
  // Pending > 1 Year (not returned, days > 365) = 46
  // Remaining not returned (<= 365 days) = 32 (12 <=90d, 10 91-180d, 10 181-365d)
  const list: UatTerminal[] = [];
  const vendors = INITIAL_VENDORS.map((v) => v.vendorName);
  const staff = INITIAL_STAFF_NAMES;
  const posTypes = INITIAL_MASTER_LISTS.posType;
  const methods = INITIAL_MASTER_LISTS.integrationMethod;
  const testStatuses = INITIAL_MASTER_LISTS.posTestStatus;

  interface BucketSpec {
    count: number;
    kind: 'gt1y' | 'missing' | 'd90' | 'd180' | 'd365' | 'returned';
  }

  const buckets: BucketSpec[] = [
    { count: 46, kind: 'gt1y' },
    { count: 56, kind: 'missing' },
    { count: 12, kind: 'd90' },
    { count: 10, kind: 'd180' },
    { count: 10, kind: 'd365' },
    { count: 7, kind: 'returned' },
  ];

  let idx = 0;
  for (const bucket of buckets) {
    for (let i = 0; i < bucket.count; i++) {
      idx++;
      const vendor = vendors[(idx * 3) % vendors.length];
      const posType = posTypes[idx % posTypes.length];
      const outlet = `${OUTLET_PREFIXES[idx % OUTLET_PREFIXES.length]} (${BRANCH_SUFFIXES[(idx * 5) % BRANCH_SUFFIXES.length]})`;
      const method = methods[idx % methods.length];
      const installer =
        bucket.kind === 'missing' && idx % 3 === 0
          ? ''
          : staff[idx % staff.length];

      let installDate = '';
      let returnDate = '';
      let posTestStatus = testStatuses[idx % 6];
      let remarks = '';

      if (bucket.kind === 'gt1y') {
        const daysAgo = 385 + ((idx * 17) % 480);
        installDate = isoDaysAgo(daysAgo);
        posTestStatus = idx % 2 === 0 ? 'Pending Integration' : 'Awaiting Merchant';
        remarks = 'Long-running UAT unit; follow up with vendor dev team';
      } else if (bucket.kind === 'missing') {
        installDate = '';
        posTestStatus = 'Awaiting Merchant';
        remarks = 'Handover logged without install date';
      } else if (bucket.kind === 'd90') {
        installDate = isoDaysAgo(8 + ((idx * 7) % 75));
        posTestStatus = 'API Testing';
        remarks = 'Active developer sandbox testing';
      } else if (bucket.kind === 'd180') {
        installDate = isoDaysAgo(105 + ((idx * 9) % 68));
        posTestStatus = 'SDK Debug';
        remarks = 'Awaiting POS receipt print confirmation';
      } else if (bucket.kind === 'd365') {
        installDate = isoDaysAgo(200 + ((idx * 13) % 150));
        posTestStatus = 'Firmware Check';
        remarks = 'Merchant scheduling final sign-off';
      } else if (bucket.kind === 'returned') {
        installDate = isoDaysAgo(120 + i * 18);
        returnDate = isoDaysAgo(12 + i * 5);
        posTestStatus = 'Returned to Stock';
        remarks = 'UAT completed and device returned to inventory';
      }

      const serialSuffix = String(104200 + idx * 13).padStart(8, '0');
      const midSuffix = String(620001000 + idx * 7);
      const staffEntry =
        (installer ? findStaffDirectoryEntry(installer) : undefined) ??
        STAFF_DIRECTORY[idx % STAFF_DIRECTORY.length];
      const branch = { code: staffEntry.branchCode, name: staffEntry.branchName };

      list.push({
        id: `uat-${String(idx).padStart(3, '0')}`,
        no: idx,
        serialNumber: `WPQ2-${serialSuffix}`,
        mid: `855${midSuffix}`,
        terminalType: posType.includes('Pro') ? 'WizarPOS Pro' : 'WizarPOS Q2',
        terminalName: outlet,
        systemName: vendor,
        posTestStatus,
        posType,
        testingReason: TESTING_REASONS[idx % TESTING_REASONS.length],
        integrationMethod: method,
        installDate,
        returnDate,
        installBy: installer,
        branchCode: branch.code,
        branchName: branch.name,
        telegramGroup: `POS-UAT-${vendor.split(' ')[0]}`,
        remarks,
      });
    }
  }

  return list;
}

function generateSeedLiveTerminals(): LiveTerminal[] {
  // Exact counts required:
  // Total Live POS = 1,445
  // 2026 YTD Live = 297
  // Missing System Company = 1,009
  // Yearly totals summing to 1,445:
  const yearQuotas: Array<{ year: number; count: number }> = [
    { year: 2017, count: 28 },
    { year: 2018, count: 52 },
    { year: 2019, count: 84 },
    { year: 2020, count: 96 },
    { year: 2021, count: 128 },
    { year: 2022, count: 164 },
    { year: 2023, count: 185 },
    { year: 2024, count: 198 },
    { year: 2025, count: 213 },
    { year: 2026, count: 297 },
  ];

  // Location distribution across 1,445 rows
  // Phnom Penh, Sihanoukville, Kandal, Siem Reap, Battambang, Other Provinces
  const locationPool: string[] = [
    ...Array(68).fill('Phnom Penh'),
    ...Array(10).fill('Sihanoukville'),
    ...Array(7).fill('Kandal'),
    ...Array(6).fill('Siem Reap'),
    ...Array(4).fill('Battambang'),
    ...Array(5).fill('Other Provinces'),
  ];

  // Model distribution across 4 Wizar POS models
  const modelPool: string[] = [
    ...Array(40).fill('Wizar POS Q2_USB'),
    ...Array(28).fill('Wizar POS Q2 Pro'),
    ...Array(19).fill('Wizar POS Q2_V2'),
    ...Array(13).fill('Wizar POS Q2P'),
  ];

  const vendors = INITIAL_VENDORS.map((v) => v.vendorName);
  const merchantTypes = INITIAL_MASTER_LISTS.merchantType;
  const addressesByLoc: Record<string, string[]> = {
    'Phnom Penh': ['St. 271, Toul Tum Poung', 'Norodom Blvd, BKK1', 'Monivong Blvd, Daun Penh', 'St. 1986, Sen Sok', 'Kampuchea Krom Blvd'],
    'Sihanoukville': ['Ekareach St, Sangkat 4', 'Serendipity Rd', 'Otres Beach Blvd'],
    'Kandal': ['National Rd 1, Kien Svay', 'Ta Khmau Main St', 'National Rd 2, Takhmao'],
    'Siem Reap': ['Sivutha Blvd', 'Pub Street Area', 'Charles de Gaulle Ave'],
    'Battambang': ['Street 3, Svay Por', 'National Rd 5, Battambang'],
    'Other Provinces': ['Kampot Riverfront', 'Poipet Border Blvd', 'Kampong Cham Center', 'Svay Rieng Town'],
  };

  const list: LiveTerminal[] = [];
  let idx = 0;

  for (const { year, count } of yearQuotas) {
    for (let i = 0; i < count; i++) {
      idx++;
      const maxMonth = year === 2026 ? 12 : 12;
      const monthNum = ((i * 7 + year) % maxMonth) + 1;
      const dayNum = ((i * 11 + 3) % 28) + 1;
      const integratedDate = `${year}-${String(monthNum).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;

      const loc = locationPool[(idx * 7) % locationPool.length];
      const posType = modelPool[(idx * 3) % modelPool.length];
      const outlet = `${OUTLET_PREFIXES[(idx * 5) % OUTLET_PREFIXES.length]} ${BRANCH_SUFFIXES[(idx * 11) % BRANCH_SUFFIXES.length]}`;
      const addrList = addressesByLoc[loc] || addressesByLoc['Phnom Penh'];
      const address = addrList[idx % addrList.length];

      // Exactly 1,009 missing System Company out of 1,445
      // Put 1,009 empty and 436 populated
      const hasSystemCompany = idx > 1009;
      const systemCompany = hasSystemCompany ? vendors[idx % vendors.length] : '';

      const status: LiveTerminal['status'] =
        idx % 29 === 0 ? 'INACTIVE' : idx % 17 === 0 ? 'PENDING' : 'LIVE';

      const tid = String(88001000 + idx);
      const mid = `85500${String(100000 + Math.floor(idx / 2)).padStart(6, '0')}`;
      const staff = INITIAL_STAFF_NAMES;
      const installerName = staff[idx % staff.length];
      const staffEntry =
        findStaffDirectoryEntry(installerName) ?? STAFF_DIRECTORY[idx % STAFF_DIRECTORY.length];
      const branch = { code: staffEntry.branchCode, name: staffEntry.branchName };

      list.push({
        id: `live-${String(idx).padStart(4, '0')}`,
        no: idx,
        month: getMonthLabelFromIso(integratedDate),
        posType,
        outletName: outlet,
        address,
        mid,
        tid,
        location: loc,
        serviceType: posType === 'Wizar POS Q2_USB' ? 'ECR USB' : 'ECR Cloud / IP',
        merchantType: merchantTypes[idx % merchantTypes.length],
        systemCompany,
        status,
        integratedDate,
        installerName,
        branchCode: branch.code,
        branchName: branch.name,
        groupTelegram: systemCompany ? `Live-${systemCompany.split(' ')[0]}` : 'POS-Ops-General',
        remark: hasSystemCompany ? 'Verified live deployment' : 'Legacy record — assign System Company',
      });
    }
  }

  return list;
}

export function generateSeedInstallerReports(
  liveTerminals: LiveTerminal[]
): InstallerReportRecord[] {
  const simProviders = ['Smart', 'Cellcard', 'Metfone', 'Smart', 'Wi-Fi Only'];
  const recentSource = [...liveTerminals]
    .sort((a, b) => (b.integratedDate || '').localeCompare(a.integratedDate || ''))
    .slice(0, 120);

  const usedMerchants = new Set<string>();
  const usedTids = new Set<string>();
  const usedSerials = new Set<string>();

  return recentSource.map((t, index) => {
    const num = index + 1;
    const hasStand = index % 4 !== 1;
    const hasDock = index % 5 !== 2;
    const simCard = simProviders[index % simProviders.length];
    const snPrefix = t.posType.includes('Pro')
      ? 'WPQ2P'
      : t.posType.includes('Q2P')
        ? 'WP2P'
        : t.posType.includes('V2')
          ? 'WPQ2V'
          : 'WPQ2U';

    let serialNumber = `${snPrefix}${String(260100 + num)}`;
    while (usedSerials.has(serialNumber.toLowerCase())) {
      serialNumber = `${snPrefix}${String(260100 + num + usedSerials.size)}`;
    }
    usedSerials.add(serialNumber.toLowerCase());

    let tid = t.tid || String(88009000 + num);
    while (usedTids.has(tid.toLowerCase())) {
      tid = String(Number(tid) + 10000 + num);
    }
    usedTids.add(tid.toLowerCase());

    let merchantName = t.outletName || `Merchant #${num}`;
    if (usedMerchants.has(merchantName.toLowerCase())) {
      merchantName = `${merchantName} #${num}`;
    }
    usedMerchants.add(merchantName.toLowerCase());

    const statusUpper = (t.status || 'LIVE').toUpperCase();
    // Distribute NEW (~65%), REPLACE (~24%), and HOLD (~11%)
    const merchantStatus =
      statusUpper === 'PENDING' || index % 11 === 4
        ? 'HOLD'
        : index % 7 === 2 || index % 7 === 5
          ? 'REPLACE'
          : 'NEW';

    return {
      id: `inst-${String(num).padStart(4, '0')}`,
      no: num,
      types: t.posType || 'Wizar POS Q2 Pro',
      serialNumber,
      tid,
      mid: t.mid || `85500${String(200000 + num).padStart(6, '0')}`,
      merchantName,
      installType:
        merchantStatus === 'REPLACE'
          ? 'Replace'
          : merchantStatus === 'NEW'
            ? 'New Install'
            : '',
      location: t.location || 'Phnom Penh',
      status: statusUpper,
      address: t.address || '',
      posStand: hasStand ? 'Yes' : 'No',
      posStandInstallDate: hasStand ? t.integratedDate : '',
      chargingDock: hasDock ? 'Yes' : 'No',
      simCard,
      merchantStatus,
      installDate: t.integratedDate,
      installBy: t.installerName,
      zoneLead: INITIAL_MASTER_LISTS.zoneLead[index % INITIAL_MASTER_LISTS.zoneLead.length] ?? '',
      branchCode: t.branchCode,
      branchName: t.branchName,
    };
  });
}

export function generateSeedProjectSchedules(): ZoneScheduleRecord[] {
  const samples: Array<Omit<ZoneScheduleRecord, 'id' | 'no'>> = [
    {
      serialNumber: 'WPQ2P260811',
      tid: '88014201',
      mid: '855002604101',
      merchantOutlet: 'Brown Coffee — Norodom Flagship',
      location: 'Phnom Penh',
      address: 'No. 57, Preah Norodom Blvd, Sangkat Phsar Thmei 3, Khan Daun Penh',
      zoneLead: 'OEUNG Yongchhy',
      assignedStaff: 'VANN Reaksmey',
      branchCode: '801',
      branchName: 'Central Market Branch',
      actionDate: isoDaysOffset(0),
      scheduleDate: isoDaysOffset(0),
      timeSlot: 'Morning (08:30–12:00)',
      projectName: 'Q2 Pro Rollout Wave 1',
      zoneName: 'Q2 Pro Rollout Wave 1',
      targetCount: 1,
      status: 'Scheduled',
      remark: 'Coordinate with store manager at 09:00 AM',
    },
    {
      serialNumber: 'WPQ2P260812',
      tid: '88014202',
      mid: '855002604102',
      merchantOutlet: 'Lucky Supermarket — Chamkar Mon',
      location: 'Phnom Penh',
      address: 'No. 160, Preah Sihanouk Blvd, Sangkat Boeng Keng Kang 1, Khan Chamkar Mon',
      zoneLead: 'LENG Rothana',
      assignedStaff: 'Chan Borin',
      branchCode: '132',
      branchName: 'Chamkar Mon Branch',
      actionDate: isoDaysOffset(0),
      scheduleDate: isoDaysOffset(0),
      timeSlot: 'Afternoon (13:00–17:00)',
      projectName: 'POS Stand Upgrade',
      zoneName: 'POS Stand Upgrade',
      targetCount: 2,
      status: 'In Progress',
      remark: 'Replace countertop stand & verify QR push',
    },
    {
      serialNumber: 'WPQ2U260813',
      tid: '88014203',
      mid: '855002604103',
      merchantOutlet: 'Tube Coffee — Boeng Trabaek',
      location: 'Phnom Penh',
      address: 'St. 105 & St. 432, Sangkat Boeng Trabaek, Khan Chamkar Mon',
      zoneLead: 'MANN Vanna',
      assignedStaff: 'NEANG Chungheang',
      branchCode: '123',
      branchName: 'Boeng Trabaek Branch',
      actionDate: isoDaysOffset(1),
      scheduleDate: isoDaysOffset(1),
      timeSlot: 'Full Day (08:30–17:00)',
      projectName: 'Q2 Pro Rollout Wave 1',
      zoneName: 'Q2 Pro Rollout Wave 1',
      targetCount: 1,
      status: 'Scheduled',
      remark: 'Bring spare SIM card & charging dock',
    },
    {
      serialNumber: 'WPQ2P260814',
      tid: '88014204',
      mid: '855002604104',
      merchantOutlet: 'U-Care Pharmacy — Central Branch',
      location: 'Phnom Penh',
      address: 'No. 28, St. 130, Sangkat Phsar Thmei 2, Khan Daun Penh',
      zoneLead: 'NGET Monioudom',
      assignedStaff: 'CHHET Chhea',
      branchCode: '106',
      branchName: 'Central Branch',
      actionDate: isoDaysOffset(-1),
      scheduleDate: isoDaysOffset(-1),
      timeSlot: 'Morning (08:30–12:00)',
      projectName: 'USB to Wireless Migration',
      zoneName: 'USB to Wireless Migration',
      targetCount: 1,
      status: 'Completed',
      remark: 'Installed, tested live transaction & signed off',
    },
    {
      serialNumber: 'WPQ2V260815',
      tid: '88014205',
      mid: '855002604105',
      merchantOutlet: 'Aeon MaxValu — Chamkar Doung',
      location: 'Phnom Penh',
      address: 'No. 45, St. 217, Sangkat Dangkao, Khan Dangkao',
      zoneLead: 'KHUN Virakboth',
      assignedStaff: 'CHHIEN Chhievthean',
      branchCode: '117',
      branchName: 'Chamkar Doung Branch',
      actionDate: isoDaysOffset(2),
      scheduleDate: isoDaysOffset(2),
      timeSlot: 'Afternoon (13:00–17:00)',
      projectName: 'Retail Key Account Expansion',
      zoneName: 'Retail Key Account Expansion',
      targetCount: 2,
      status: 'Scheduled',
      remark: 'Pending cashier counter power socket confirmation',
    },
    {
      serialNumber: 'WPQ2P260816',
      tid: '88014206',
      mid: '855002604106',
      merchantOutlet: 'KOI Thé — Borei Keyla',
      location: 'Phnom Penh',
      address: 'Building C, St. 211, Sangkat Veal Vong, Khan 7 Makara',
      zoneLead: 'OEUNG Yongchhy',
      assignedStaff: 'SEOUN Chettra',
      branchCode: '101',
      branchName: 'Borei Keyla Branch',
      actionDate: isoDaysOffset(-2),
      scheduleDate: isoDaysOffset(-2),
      timeSlot: 'Morning (08:30–12:00)',
      projectName: 'POS Stand Upgrade',
      zoneName: 'POS Stand Upgrade',
      targetCount: 1,
      status: 'On Hold',
      remark: 'Merchant requested reschedule after renovation',
    },
  ];

  return samples.map((item, idx) => ({
    ...item,
    id: `ps-sample-${String(idx + 1).padStart(3, '0')}`,
    no: idx + 1,
  }));
}

export function createSeedWorkspaceState(): PosWorkspaceState {
  const liveTerminals = generateSeedLiveTerminals();
  return {
    uatTerminals: generateSeedUatTerminals(),
    liveTerminals,
    vendors: INITIAL_VENDORS,
    masterLists: INITIAL_MASTER_LISTS,
    merchantPinLogs: [],
    onSiteActions: [],
    installerReports: generateSeedInstallerReports(liveTerminals),
    zoneSchedules: generateSeedProjectSchedules(),
    lastUpdated: new Date().toISOString(),
  };
}
