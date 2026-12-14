import { User } from 'firebase/auth';
import {
  collection,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Unsubscribe,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  LiveTerminal,
  MasterListKey,
  MasterLists,
  PosWorkspaceState,
  UatTerminal,
  VendorInfo,
} from '../types/pos';

export const WORKSPACE_ID = 'pos-ops-main';

function sanitizeStr(val: string | undefined | null, maxLen: number): string {
  return (val ?? '').trim().slice(0, maxLen);
}

function buildUatPayload(t: UatTerminal, uid: string) {
  return {
    no: Number.isFinite(t.no) && t.no >= 0 ? t.no : 0,
    serialNumber: sanitizeStr(t.serialNumber, 80) || 'N/A',
    mid: sanitizeStr(t.mid, 80),
    terminalType: sanitizeStr(t.terminalType, 80) || 'WizarPOS Q2',
    terminalName: sanitizeStr(t.terminalName, 160) || 'Unnamed Terminal',
    systemName: sanitizeStr(t.systemName, 120),
    posTestStatus: sanitizeStr(t.posTestStatus, 80),
    posType: sanitizeStr(t.posType, 80),
    testingReason: sanitizeStr(t.testingReason, 240),
    integrationMethod: sanitizeStr(t.integrationMethod, 100),
    installDate: sanitizeStr(t.installDate, 20),
    returnDate: sanitizeStr(t.returnDate, 20),
    installBy: sanitizeStr(t.installBy, 100),
    branchCode: sanitizeStr(t.branchCode, 40),
    branchName: sanitizeStr(t.branchName, 120),
    telegramGroup: sanitizeStr(t.telegramGroup, 120),
    remarks: sanitizeStr(t.remarks, 500),
    updatedBy: uid,
    updatedAt: serverTimestamp(),
  };
}

function buildLivePayload(l: LiveTerminal, uid: string) {
  return {
    no: Number.isFinite(l.no) && l.no >= 0 ? l.no : 0,
    month: sanitizeStr(l.month, 30),
    posType: sanitizeStr(l.posType, 80) || 'Wizar POS Q2_USB',
    outletName: sanitizeStr(l.outletName, 180) || 'Unnamed Outlet',
    address: sanitizeStr(l.address, 240),
    mid: sanitizeStr(l.mid, 80),
    tid: sanitizeStr(l.tid, 80) || 'N/A',
    location: sanitizeStr(l.location, 80),
    serviceType: sanitizeStr(l.serviceType, 80),
    merchantType: sanitizeStr(l.merchantType, 100),
    systemCompany: sanitizeStr(l.systemCompany, 120),
    status: sanitizeStr(l.status, 30) || 'LIVE',
    integratedDate: sanitizeStr(l.integratedDate, 20),
    installerName: sanitizeStr(l.installerName, 100),
    branchCode: sanitizeStr(l.branchCode, 40),
    branchName: sanitizeStr(l.branchName, 120),
    groupTelegram: sanitizeStr(l.groupTelegram, 120),
    remark: sanitizeStr(l.remark, 500),
    updatedBy: uid,
    updatedAt: serverTimestamp(),
  };
}

function buildVendorPayload(v: VendorInfo, uid: string) {
  return {
    vendorName: sanitizeStr(v.vendorName, 120) || 'Unnamed Vendor',
    qd6Support: sanitizeStr(v.qd6Support, 40) || 'Working',
    q2ProSupport: sanitizeStr(v.q2ProSupport, 40) || 'Working',
    readinessStatus: sanitizeStr(v.readinessStatus, 40) || 'Ready',
    contactPerson: sanitizeStr(v.contactPerson, 120),
    contactNumber: sanitizeStr(v.contactNumber, 60),
    terminalSupport: sanitizeStr(v.terminalSupport, 160),
    integrationMethod: sanitizeStr(v.integrationMethod, 100),
    updatedBy: uid,
    updatedAt: serverTimestamp(),
  };
}

function buildMasterListPayload(key: MasterListKey, items: string[], uid: string) {
  const cleaned = items
    .map((item) => sanitizeStr(item, 160))
    .filter(Boolean)
    .slice(0, 500);
  return {
    key,
    items: cleaned.length > 0 ? cleaned : ['Default'],
    updatedBy: uid,
    updatedAt: serverTimestamp(),
  };
}

export async function ensureWorkspaceMembership(user: User): Promise<boolean> {
  const memberPath = `workspaces/${WORKSPACE_ID}/members/${user.uid}`;
  const memberRef = doc(db, 'workspaces', WORKSPACE_ID, 'members', user.uid);
  try {
    const existing = await getDoc(memberRef);
    if (!existing.exists()) {
      const role = user.email === 'virakbothkhun3@gmail.com' ? 'admin' : 'member';
      await setDoc(memberRef, {
        uid: user.uid,
        email: sanitizeStr(user.email, 254) || 'user@example.com',
        displayName: sanitizeStr(user.displayName, 120) || 'Team Member',
        role,
        joinedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, memberPath);
  }

  const wsPath = `workspaces/${WORKSPACE_ID}`;
  try {
    const wsDoc = await getDoc(doc(db, 'workspaces', WORKSPACE_ID));
    return wsDoc.exists() && wsDoc.data()?.seeded === true;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, wsPath);
  }
}

async function clearSubcollection(subName: string) {
  const snap = await getDocs(
    query(collection(db, 'workspaces', WORKSPACE_ID, subName), limit(5000))
  );
  if (snap.empty) return;
  const CHUNK = 400;
  for (let i = 0; i < snap.docs.length; i += CHUNK) {
    const batch = writeBatch(db);
    for (const d of snap.docs.slice(i, i + CHUNK)) {
      batch.delete(d.ref);
    }
    await batch.commit();
  }
}

export async function publishWorkspaceToCloud(
  state: PosWorkspaceState,
  user: User,
  onProgress?: (label: string) => void
): Promise<void> {
  const wsPath = `workspaces/${WORKSPACE_ID}`;
  const wsRef = doc(db, 'workspaces', WORKSPACE_ID);

  try {
    const existingWs = await getDoc(wsRef);
    if (!existingWs.exists()) {
      await setDoc(wsRef, {
        name: 'Operation Workspace',
        ownerId: user.uid,
        seeded: true,
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(wsRef, {
        seeded: true,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, wsPath);
  }

  if (onProgress) onProgress('Clearing previous cloud records...');
  try {
    await clearSubcollection('pos_uat');
    await clearSubcollection('integration');
    await clearSubcollection('vendor_information');
    await clearSubcollection('master_lists');
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `workspaces/${WORKSPACE_ID}`);
  }

  const ops: Array<{ ref: ReturnType<typeof doc>; data: Record<string, unknown> }> = [];

  for (const u of state.uatTerminals) {
    const safeId = u.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
    ops.push({
      ref: doc(db, 'workspaces', WORKSPACE_ID, 'pos_uat', safeId),
      data: buildUatPayload(u, user.uid),
    });
  }

  for (const l of state.liveTerminals) {
    const safeId = l.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
    ops.push({
      ref: doc(db, 'workspaces', WORKSPACE_ID, 'integration', safeId),
      data: buildLivePayload(l, user.uid),
    });
  }

  for (const v of state.vendors) {
    const safeId = v.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
    ops.push({
      ref: doc(db, 'workspaces', WORKSPACE_ID, 'vendor_information', safeId),
      data: buildVendorPayload(v, user.uid),
    });
  }

  const listKeys = Object.keys(state.masterLists) as MasterListKey[];
  for (const key of listKeys) {
    ops.push({
      ref: doc(db, 'workspaces', WORKSPACE_ID, 'master_lists', key),
      data: buildMasterListPayload(key, state.masterLists[key], user.uid),
    });
  }

  const CHUNK_SIZE = 400;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const slice = ops.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const op of slice) {
      batch.set(op.ref, op.data);
    }
    if (onProgress) {
      onProgress(`Syncing ${Math.min(i + slice.length, ops.length)} / ${ops.length} records...`);
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `workspaces/${WORKSPACE_ID}/batch`);
    }
  }
}

export async function saveUatTerminalToCloud(
  terminal: UatTerminal,
  uid: string,
  isNew: boolean
): Promise<void> {
  const safeId = terminal.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  const path = `workspaces/${WORKSPACE_ID}/pos_uat/${safeId}`;
  const ref = doc(db, 'workspaces', WORKSPACE_ID, 'pos_uat', safeId);
  try {
    if (isNew) {
      await setDoc(ref, buildUatPayload(terminal, uid));
    } else {
      await updateDoc(ref, buildUatPayload(terminal, uid));
    }
  } catch (error) {
    handleFirestoreError(
      error,
      isNew ? OperationType.CREATE : OperationType.UPDATE,
      path
    );
  }
}

export async function markUatReturnedInCloud(
  uatId: string,
  returnDate: string,
  uid: string
): Promise<void> {
  const safeId = uatId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  const path = `workspaces/${WORKSPACE_ID}/pos_uat/${safeId}`;
  const ref = doc(db, 'workspaces', WORKSPACE_ID, 'pos_uat', safeId);
  try {
    await updateDoc(ref, {
      returnDate: sanitizeStr(returnDate, 20),
      posTestStatus: 'Returned to Stock',
      updatedBy: uid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveLiveTerminalToCloud(
  terminal: LiveTerminal,
  uid: string,
  options: { isNew: boolean; promoteUat?: UatTerminal; todayIso?: string }
): Promise<void> {
  const safeLiveId = terminal.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  const liveRef = doc(db, 'workspaces', WORKSPACE_ID, 'integration', safeLiveId);
  const livePath = `workspaces/${WORKSPACE_ID}/integration/${safeLiveId}`;

  if (options.promoteUat && options.todayIso) {
    const safeUatId = options.promoteUat.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
    const uatRef = doc(db, 'workspaces', WORKSPACE_ID, 'pos_uat', safeUatId);
    const updatedRemark = options.promoteUat.remarks
      ? `${options.promoteUat.remarks} | Promoted to Live (TID ${terminal.tid})`
      : `Promoted to Live (TID ${terminal.tid})`;

    const batch = writeBatch(db);
    batch.set(liveRef, buildLivePayload(terminal, uid));
    batch.update(uatRef, {
      returnDate: sanitizeStr(options.todayIso, 20),
      posTestStatus: 'Returned to Stock',
      remarks: sanitizeStr(updatedRemark, 500),
      updatedBy: uid,
      updatedAt: serverTimestamp(),
    });
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, livePath);
    }
    return;
  }

  try {
    if (options.isNew) {
      await setDoc(liveRef, buildLivePayload(terminal, uid));
    } else {
      await updateDoc(liveRef, {
        ...buildLivePayload(terminal, uid),
        accountName: deleteField(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      options.isNew ? OperationType.CREATE : OperationType.UPDATE,
      livePath
    );
  }
}

export async function saveVendorToCloud(
  vendor: VendorInfo,
  uid: string,
  updatedSystemTeam?: string[]
): Promise<void> {
  const safeId = vendor.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  const vendorRef = doc(db, 'workspaces', WORKSPACE_ID, 'vendor_information', safeId);
  const vendorPath = `workspaces/${WORKSPACE_ID}/vendor_information/${safeId}`;

  if (updatedSystemTeam) {
    const batch = writeBatch(db);
    batch.set(vendorRef, buildVendorPayload(vendor, uid));
    batch.set(
      doc(db, 'workspaces', WORKSPACE_ID, 'master_lists', 'systemTeam'),
      buildMasterListPayload('systemTeam', updatedSystemTeam, uid)
    );
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, vendorPath);
    }
    return;
  }

  try {
    await setDoc(vendorRef, buildVendorPayload(vendor, uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, vendorPath);
  }
}

export async function saveMasterListToCloud(
  key: MasterListKey,
  items: string[],
  uid: string
): Promise<void> {
  const path = `workspaces/${WORKSPACE_ID}/master_lists/${key}`;
  const ref = doc(db, 'workspaces', WORKSPACE_ID, 'master_lists', key);
  try {
    await setDoc(ref, buildMasterListPayload(key, items, uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export interface SnapshotCallbacks {
  onUat: (rows: UatTerminal[], isRemoteUpdate: boolean, count: number) => void;
  onLive: (rows: LiveTerminal[], isRemoteUpdate: boolean, count: number) => void;
  onVendors: (rows: VendorInfo[], isRemoteUpdate: boolean, count: number) => void;
  onMasterLists: (lists: Partial<MasterLists>, isRemoteUpdate: boolean, count: number) => void;
  onListenerError: (err: unknown) => void;
}

export function subscribeWorkspaceCollections(callbacks: SnapshotCallbacks): Unsubscribe {
  const initialDone = {
    uat: false,
    live: false,
    vendors: false,
    lists: false,
  };

  const uatPath = `workspaces/${WORKSPACE_ID}/pos_uat`;
  const unsubUat = onSnapshot(
    query(collection(db, 'workspaces', WORKSPACE_ID, 'pos_uat'), limit(1000)),
    (snap) => {
      const rows: UatTerminal[] = snap.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            no: Number(data.no) || 0,
            serialNumber: String(data.serialNumber ?? ''),
            mid: String(data.mid ?? ''),
            terminalType: String(data.terminalType ?? ''),
            terminalName: String(data.terminalName ?? ''),
            systemName: String(data.systemName ?? ''),
            posTestStatus: String(data.posTestStatus ?? ''),
            posType: String(data.posType ?? ''),
            testingReason: String(data.testingReason ?? ''),
            integrationMethod: String(data.integrationMethod ?? ''),
            installDate: String(data.installDate ?? ''),
            returnDate: String(data.returnDate ?? ''),
            installBy: String(data.installBy ?? ''),
            branchCode: String(data.branchCode ?? ''),
            branchName: String(data.branchName ?? ''),
            telegramGroup: String(data.telegramGroup ?? ''),
            remarks: String(data.remarks ?? ''),
          };
        })
        .sort((a, b) => a.no - b.no);

      const isRemote =
        initialDone.uat && !snap.metadata.hasPendingWrites && snap.docChanges().length > 0;
      initialDone.uat = true;
      callbacks.onUat(rows, isRemote, snap.docChanges().length);
    },
    (error) => {
      callbacks.onListenerError(error);
      handleFirestoreError(error, OperationType.LIST, uatPath);
    }
  );

  const livePath = `workspaces/${WORKSPACE_ID}/integration`;
  const unsubLive = onSnapshot(
    query(collection(db, 'workspaces', WORKSPACE_ID, 'integration'), limit(5000)),
    (snap) => {
      const rows: LiveTerminal[] = snap.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            no: Number(data.no) || 0,
            month: String(data.month ?? ''),
            posType: String(data.posType ?? ''),
            outletName: String(data.outletName ?? ''),
            address: String(data.address ?? ''),
            mid: String(data.mid ?? ''),
            tid: String(data.tid ?? ''),
            location: String(data.location ?? ''),
            serviceType: String(data.serviceType ?? ''),
            merchantType: String(data.merchantType ?? ''),
            systemCompany: String(data.systemCompany ?? ''),
            status: String(data.status ?? 'LIVE'),
            integratedDate: String(data.integratedDate ?? ''),
            installerName: String(data.installerName ?? ''),
            branchCode: String(data.branchCode ?? ''),
            branchName: String(data.branchName ?? ''),
            groupTelegram: String(data.groupTelegram ?? ''),
            remark: String(data.remark ?? ''),
          };
        })
        .sort((a, b) => a.no - b.no);

      const isRemote =
        initialDone.live && !snap.metadata.hasPendingWrites && snap.docChanges().length > 0;
      initialDone.live = true;
      callbacks.onLive(rows, isRemote, snap.docChanges().length);
    },
    (error) => {
      callbacks.onListenerError(error);
      handleFirestoreError(error, OperationType.LIST, livePath);
    }
  );

  const vendorPath = `workspaces/${WORKSPACE_ID}/vendor_information`;
  const unsubVendors = onSnapshot(
    query(collection(db, 'workspaces', WORKSPACE_ID, 'vendor_information'), limit(200)),
    (snap) => {
      const rows: VendorInfo[] = snap.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            vendorName: String(data.vendorName ?? ''),
            qd6Support: String(data.qd6Support ?? 'Working'),
            q2ProSupport: String(data.q2ProSupport ?? 'Working'),
            readinessStatus: String(data.readinessStatus ?? 'Ready'),
            contactPerson: String(data.contactPerson ?? ''),
            contactNumber: String(data.contactNumber ?? ''),
            terminalSupport: String(data.terminalSupport ?? ''),
            integrationMethod: String(data.integrationMethod ?? ''),
          };
        })
        .sort((a, b) => a.id.localeCompare(b.id));

      const isRemote =
        initialDone.vendors && !snap.metadata.hasPendingWrites && snap.docChanges().length > 0;
      initialDone.vendors = true;
      callbacks.onVendors(rows, isRemote, snap.docChanges().length);
    },
    (error) => {
      callbacks.onListenerError(error);
      handleFirestoreError(error, OperationType.LIST, vendorPath);
    }
  );

  const listsPath = `workspaces/${WORKSPACE_ID}/master_lists`;
  const unsubLists = onSnapshot(
    query(collection(db, 'workspaces', WORKSPACE_ID, 'master_lists'), limit(20)),
    (snap) => {
      const nextLists: Partial<MasterLists> = {};
      for (const d of snap.docs) {
        const data = d.data();
        const key = d.id as MasterListKey;
        if (Array.isArray(data.items)) {
          nextLists[key] = data.items.map((x) => String(x));
        }
      }
      const isRemote =
        initialDone.lists && !snap.metadata.hasPendingWrites && snap.docChanges().length > 0;
      initialDone.lists = true;
      callbacks.onMasterLists(nextLists, isRemote, snap.docChanges().length);
    },
    (error) => {
      callbacks.onListenerError(error);
      handleFirestoreError(error, OperationType.LIST, listsPath);
    }
  );

  return () => {
    unsubUat();
    unsubLive();
    unsubVendors();
    unsubLists();
  };
}
