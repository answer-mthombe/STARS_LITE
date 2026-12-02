import { useEffect, useRef, useState } from "react";
import { AppState, PermissionsAndroid, Platform } from "react-native";
import { BleManager, Device, ScanMode, State } from "react-native-ble-plx";

import { studentAttendanceRepository } from "@/services/supabase/studentAttendanceRepository";

// ============================================
// STARS BEACON CONFIGURATION
// ============================================

const BEACON_NAME = "STARS_Beacon";

const BEACON_UUID = "E2C56DB5-DFFB-48D2-B060-D0F5A71096E0";
const BEACON_MAJOR = 1;
const BEACON_MINOR = 1;

const RSSI_INSIDE_THRESHOLD = -75;

const EXIT_DEBOUNCE_MS = 12000;
const BEACON_TIMEOUT_MS = 15000;
const SCAN_TICK_MS = 2000;

const INITIAL_RESTART_DELAY_MS = 3000;
const MAX_RESTART_DELAY_MS = 15000;

const ADVERTISEMENT_WATCHDOG_MS = 45000;
const POST_RECOVERY_GRACE_MS = 15000;

// --- Beacon-specific self-healing ---
// If the beacon has not been seen for this long, restart the scan.
const BEACON_SCAN_WATCHDOG_MS = 20000;
// Restart the scan anyway this often, to beat Android's silent throttling.
const PERIODIC_SCAN_REFRESH_MS = 120000;
// Android allows only 5 scan starts per 30s, so keep restarts apart.
const SOFT_RESTART_COOLDOWN_MS = 12000;
// After this many soft restarts without seeing the beacon, rebuild the manager.
const MAX_SOFT_RESTARTS_BEFORE_HARD = 3;
// Limit UI updates from the very frequent advertisement callback.
const UI_UPDATE_INTERVAL_MS = 1000;

const BASE64_CHARS =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

// ============================================
// TYPES
// ============================================

export type ScannerState = {
  scanning: boolean;
  rssi: number | null;
  inside: boolean;
  lastEvent: string | null;
  error: string | null;
};

// ============================================
// BASE64 DECODER
// ============================================

function decodeBase64(value: string): number[] {
  const bytes: number[] = [];

  let buffer = 0;
  let bits = 0;

  for (const character of value) {
    if (character === "=") break;

    const digit = BASE64_CHARS.indexOf(character);

    if (digit < 0) continue;

    buffer = (buffer << 6) | digit;
    bits += 6;

    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }

  return bytes;
}

// ============================================
// IDENTIFY THE ACTUAL STARS IBEACON
// ============================================

function matchesStarsBeacon(device: Device): boolean {
  const deviceName = (device.name || device.localName || "").trim();

  if (!device.manufacturerData) {
    // Name is a fallback only when manufacturer data is absent
    // (e.g. when only the scan-response packet was received).
    return deviceName === BEACON_NAME;
  }

  try {
    const bytes = decodeBase64(device.manufacturerData);

    // Format A: 4C 00 02 15 ...   Format B: 02 15 ...
    let offset = 0;

    if (bytes[0] === 0x4c && bytes[1] === 0x00) {
      offset = 2;
    }

    if (
      bytes.length < offset + 22 ||
      bytes[offset] !== 0x02 ||
      bytes[offset + 1] !== 0x15
    ) {
      return false;
    }

    const expectedUuid = BEACON_UUID.replace(/-/g, "").toLowerCase();

    const actualUuid = bytes
      .slice(offset + 2, offset + 18)
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");

    if (actualUuid !== expectedUuid) {
      return false;
    }

    const major = (bytes[offset + 18] << 8) | bytes[offset + 19];
    const minor = (bytes[offset + 20] << 8) | bytes[offset + 21];

    return major === BEACON_MAJOR && minor === BEACON_MINOR;
  } catch (error) {
    console.warn("[STARS] Beacon manufacturer data error:", error);
    return false;
  }
}

// ============================================
// ANDROID PERMISSIONS
// ============================================

async function ensureBluetoothPermissions(): Promise<boolean> {
  if (Platform.OS !== "android") {
    return true;
  }

  try {
    const apiLevel = Number(Platform.Version);

    if (apiLevel >= 31) {
      const result = await PermissionsAndroid.requestMultiple([
        PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
        PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
      ]);

      return (
        result[PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN] ===
          PermissionsAndroid.RESULTS.GRANTED &&
        result[PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT] ===
          PermissionsAndroid.RESULTS.GRANTED
      );
    }

    const result = await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION
    );

    return result === PermissionsAndroid.RESULTS.GRANTED;
  } catch (error) {
    console.error("[STARS] Permission error:", error);
    return false;
  }
}

// ============================================
// MAIN BEACON SCANNER
// ============================================

export function useBeaconScanner(
  activeSessionId: string | null,
  studentId: string | null
) {
  const [state, setState] = useState<ScannerState>({
    scanning: false,
    rssi: null,
    inside: false,
    lastEvent: null,
    error: null,
  });

  const lastRssiRef = useRef<number | null>(null);
  const lastSeenAtRef = useRef<number | null>(null);
  const weakSinceRef = useRef<number | null>(null);

  const insideRef = useRef(false);
  const processingRef = useRef(false);

  useEffect(() => {
    if (!activeSessionId || !studentId) {
      setState({
        scanning: false,
        rssi: null,
        inside: false,
        lastEvent: null,
        error: null,
      });

      return;
    }

    const sessionId = activeSessionId;
    const currentStudentId = studentId;

    let cancelled = false;

    let manager: BleManager | null = null;

    let scanOperational = false;
    let startInProgress = false;

    let generation = 0;

    let tickTimer: ReturnType<typeof setInterval> | null = null;
    let restartTimer: ReturnType<typeof setTimeout> | null = null;

    let stateSubscription: { remove: () => void } | null = null;
    let appStateSubscription: { remove: () => void } | null = null;

    let lastAnyAdvertisementAt: number | null = null;
    let lastLoggedBeacon = 0;
    let lastUiUpdate = 0;

    // Set only on a full (hard) scanner start. Used for the false-exit grace.
    let scanResumedAt = 0;

    // Set on every scan start, hard or soft. Used by the beacon watchdog.
    let scanRefreshedAt = 0;
    let lastSoftRestartAt = 0;
    let softRestartCount = 0;

    let restartDelay = INITIAL_RESTART_DELAY_MS;

    // Reset session state.
    lastRssiRef.current = null;
    lastSeenAtRef.current = null;
    weakSinceRef.current = null;

    insideRef.current = false;
    processingRef.current = false;

    setState({
      scanning: false,
      rssi: null,
      inside: false,
      lastEvent: null,
      error: null,
    });

    // ========================================
    // MANAGER CLEANUP
    // ========================================

    function disposeCurrentManager() {
      const oldManager = manager;

      manager = null;
      scanOperational = false;

      if (stateSubscription) {
        try {
          stateSubscription.remove();
        } catch (error) {
          console.warn("[STARS] State listener cleanup:", error);
        }

        stateSubscription = null;
      }

      if (oldManager) {
        try {
          oldManager.stopDeviceScan();
        } catch {
          // Manager may already have stopped.
        }

        try {
          oldManager.destroy();
        } catch (error) {
          console.warn("[STARS] Manager cleanup warning:", error);
        }
      }
    }

    function isCurrent(
      currentManager: BleManager,
      currentGeneration: number
    ): boolean {
      return (
        !cancelled &&
        manager === currentManager &&
        generation === currentGeneration
      );
    }

    // ========================================
    // WAIT FOR BLUETOOTH
    // ========================================

    async function waitForBluetooth(
      currentManager: BleManager,
      currentGeneration: number
    ): Promise<void> {
      const currentState = await currentManager.state();

      if (!isCurrent(currentManager, currentGeneration)) {
        throw new Error("Scanner startup cancelled.");
      }

      if (currentState === State.PoweredOn) {
        return;
      }

      if (
        currentState === State.Unsupported ||
        currentState === State.Unauthorized
      ) {
        throw new Error(`Bluetooth unavailable: ${currentState}`);
      }

      await new Promise<void>((resolve, reject) => {
        let settled = false;
        let timeout: ReturnType<typeof setTimeout> | null = null;
        let subscription: { remove: () => void } | null = null;

        const finish = (error?: Error) => {
          if (settled) return;

          settled = true;

          if (timeout) {
            clearTimeout(timeout);
            timeout = null;
          }

          subscription?.remove();
          subscription = null;

          if (error) {
            reject(error);
          } else {
            resolve();
          }
        };

        timeout = setTimeout(() => {
          finish(new Error("Timed out waiting for Bluetooth."));
        }, 20000);

        subscription = currentManager.onStateChange((bluetoothState) => {
          if (!isCurrent(currentManager, currentGeneration)) {
            finish(new Error("Scanner startup cancelled."));
            return;
          }

          if (bluetoothState === State.PoweredOn) {
            finish();
          } else if (
            bluetoothState === State.Unsupported ||
            bluetoothState === State.Unauthorized
          ) {
            finish(new Error(`Bluetooth unavailable: ${bluetoothState}`));
          }
        }, true);
      });
    }

    // ========================================
    // HARD RECOVERY (rebuild the BLE manager)
    // ========================================

    function scheduleRecovery(reason: string) {
      if (cancelled || restartTimer) {
        return;
      }

      console.warn("[STARS] Scheduling scanner recovery:", reason);

      generation++;

      disposeCurrentManager();

      // A scanner failure is not proof that the student left.
      weakSinceRef.current = null;
      softRestartCount = 0;

      setState((previous) => ({
        ...previous,
        scanning: false,
        error: reason,
      }));

      const delay = restartDelay;

      restartDelay = Math.min(restartDelay * 2, MAX_RESTART_DELAY_MS);

      restartTimer = setTimeout(() => {
        restartTimer = null;

        if (!cancelled) {
          console.log("[STARS] Recovering BLE scanner...");
          void startScan();
        }
      }, delay);
    }

    // ========================================
    // BLUETOOTH STATE MONITOR
    // ========================================

    function monitorBluetoothState(
      currentManager: BleManager,
      currentGeneration: number
    ) {
      stateSubscription?.remove();

      stateSubscription = currentManager.onStateChange((bluetoothState) => {
        if (!isCurrent(currentManager, currentGeneration)) {
          return;
        }

        console.log("[STARS] Bluetooth state:", bluetoothState);

        if (
          bluetoothState === State.PoweredOff ||
          bluetoothState === State.Unauthorized ||
          bluetoothState === State.Unsupported
        ) {
          scheduleRecovery(`Bluetooth state changed: ${bluetoothState}`);
          return;
        }

        if (
          bluetoothState === State.PoweredOn &&
          !scanOperational &&
          !startInProgress &&
          !restartTimer
        ) {
          scheduleRecovery("Bluetooth became available again.");
        }
      }, true);
    }

    // ========================================
    // BEGIN THE ACTUAL DEVICE SCAN
    // (used by both the first start and soft restarts)
    // ========================================

    function beginDeviceScan(
      currentManager: BleManager,
      currentGeneration: number
    ) {
      currentManager.startDeviceScan(
        null,
        {
          allowDuplicates: true,
          // Low latency keeps Android from down-throttling the scan.
          scanMode: ScanMode.LowLatency,
        },
        (error, device: Device | null) => {
          if (!isCurrent(currentManager, currentGeneration)) {
            return;
          }

          if (error) {
            console.error("[STARS] BLE scan error:", error.message);
            scheduleRecovery(error.message);
            return;
          }

          if (!device) {
            return;
          }

          const now = Date.now();

          lastAnyAdvertisementAt = now;

          if (device.rssi == null) {
            return;
          }

          // Cheap early exit for every non-STARS device.
          if (!matchesStarsBeacon(device)) {
            return;
          }

          const rssi = device.rssi;

          lastRssiRef.current = rssi;
          lastSeenAtRef.current = now;

          // Beacon is healthy again.
          softRestartCount = 0;

          if (now - lastLoggedBeacon > 5000) {
            console.log(`[STARS] STARS BEACON FOUND, RSSI: ${rssi}`);
            lastLoggedBeacon = now;
          }

          // Throttle React re-renders.
          if (now - lastUiUpdate >= UI_UPDATE_INTERVAL_MS) {
            lastUiUpdate = now;

            setState((previous) => ({
              ...previous,
              scanning: true,
              rssi,
              error: null,
            }));
          }
        }
      );
    }

    // ========================================
    // SOFT RESTART (stop + start scan, same manager)
    // ========================================

    function softRestartScan(reason: string) {
      const currentManager = manager;

      if (cancelled || !currentManager || !scanOperational || startInProgress) {
        return;
      }

      const now = Date.now();

      if (now - lastSoftRestartAt < SOFT_RESTART_COOLDOWN_MS) {
        return;
      }

      lastSoftRestartAt = now;

      console.log("[STARS] Soft-restarting scan:", reason);

      const currentGeneration = generation;

      try {
        currentManager.stopDeviceScan();
      } catch {
        // Ignore: we are about to start again anyway.
      }

      // Small gap so Android registers the stop before the new start.
      setTimeout(() => {
        if (!isCurrent(currentManager, currentGeneration)) {
          return;
        }

        try {
          beginDeviceScan(currentManager, currentGeneration);
          scanRefreshedAt = Date.now();
          lastAnyAdvertisementAt = Date.now();
        } catch (error) {
          const message =
            error instanceof Error ? error.message : "Scan restart failed.";
          scheduleRecovery(message);
        }
      }, 300);
    }

    // ========================================
    // START SCANNING (full start)
    // ========================================

    async function startScan(): Promise<void> {
      if (cancelled || startInProgress || scanOperational) {
        return;
      }

      startInProgress = true;

      try {
        console.log("[STARS] Checking Bluetooth permissions...");

        const granted = await ensureBluetoothPermissions();

        if (cancelled) return;

        if (!granted) {
          throw new Error(
            "Bluetooth permissions were not granted. Enable them in Android settings."
          );
        }

        if (!manager) {
          manager = new BleManager();
        }

        const currentManager = manager;
        const currentGeneration = ++generation;

        monitorBluetoothState(currentManager, currentGeneration);

        console.log("[STARS] Waiting for Bluetooth...");

        await waitForBluetooth(currentManager, currentGeneration);

        if (!isCurrent(currentManager, currentGeneration)) {
          return;
        }

        console.log("[STARS] Bluetooth ready. Looking for STARS iBeacon...");

        lastAnyAdvertisementAt = Date.now();

        beginDeviceScan(currentManager, currentGeneration);

        if (!isCurrent(currentManager, currentGeneration)) {
          try {
            currentManager.stopDeviceScan();
          } catch {
            // Manager may already be disposed.
          }

          return;
        }

        scanOperational = true;
        scanResumedAt = Date.now();
        scanRefreshedAt = scanResumedAt;
        softRestartCount = 0;

        restartDelay = INITIAL_RESTART_DELAY_MS;

        setState((previous) => ({
          ...previous,
          scanning: true,
          error: null,
        }));

        console.log("[STARS] BLE scanner started successfully.");
      } catch (error: unknown) {
        const message =
          error instanceof Error
            ? error.message
            : "An unexpected Bluetooth error occurred.";

        if (cancelled) return;

        console.error("[STARS] Scanner startup failed:", message);

        setState((previous) => ({
          ...previous,
          scanning: false,
          error: message,
        }));

        const lowerMessage = message.toLowerCase();

        if (
          lowerMessage.includes("permission") ||
          lowerMessage.includes("unauthorized") ||
          lowerMessage.includes("unsupported")
        ) {
          disposeCurrentManager();
          return;
        }

        scheduleRecovery(message);
      } finally {
        startInProgress = false;
      }
    }

    // ========================================
    // ATTENDANCE MONITOR
    // ========================================

    function startAttendanceMonitor() {
      if (tickTimer) {
        clearInterval(tickTimer);
      }

      tickTimer = setInterval(async () => {
        if (cancelled || processingRef.current || !scanOperational) {
          return;
        }

        const now = Date.now();

        // --------------------------------
        // WATCHDOG 1: no advertisements at all
        // --------------------------------

        if (
          lastAnyAdvertisementAt !== null &&
          now - lastAnyAdvertisementAt > ADVERTISEMENT_WATCHDOG_MS
        ) {
          scheduleRecovery(
            "No Bluetooth advertisements received. Restarting scanner."
          );

          return;
        }

        // --------------------------------
        // WATCHDOG 2: beacon not seen although scanner is "running".
        // This is the failure that required leaving and re-joining.
        // --------------------------------

        const lastSeenForWatchdog = lastSeenAtRef.current ?? 0;
        const referenceTime = Math.max(lastSeenForWatchdog, scanRefreshedAt);

        if (now - referenceTime > BEACON_SCAN_WATCHDOG_MS) {
          softRestartCount++;

          if (softRestartCount > MAX_SOFT_RESTARTS_BEFORE_HARD) {
            scheduleRecovery(
              "Beacon not detected after several scan restarts. Rebuilding scanner."
            );
            return;
          }

          softRestartScan("beacon not seen recently");
        } else if (now - scanRefreshedAt > PERIODIC_SCAN_REFRESH_MS) {
          // WATCHDOG 3: preventive refresh even while everything looks fine.
          softRestartScan("periodic refresh");
        }

        const rssi = lastRssiRef.current;
        const lastSeen = lastSeenAtRef.current;

        const beaconLost =
          lastSeen === null || now - lastSeen > BEACON_TIMEOUT_MS;

        const isInside =
          !beaconLost && rssi !== null && rssi >= RSSI_INSIDE_THRESHOLD;

        const wasInside = insideRef.current;

        // --------------------------------
        // PROTECT AGAINST RECOVERY FALSE EXITS
        // --------------------------------

        if (
          wasInside &&
          beaconLost &&
          now - scanResumedAt < POST_RECOVERY_GRACE_MS
        ) {
          return;
        }

        // --------------------------------
        // STUDENT CHECK-IN / RE-ENTRY
        // --------------------------------

        if (isInside && !wasInside && rssi !== null) {
          processingRef.current = true;

          try {
            console.log("[STARS] Processing check-in...");

            const last =
              await studentAttendanceRepository.getLastEventForStudent(
                sessionId,
                currentStudentId
              );

            if (cancelled) return;

            const eventType =
              last?.eventType === "exit" || last?.eventType === "emergency"
                ? "re_entry"
                : "check_in";

            await studentAttendanceRepository.logPresence(
              sessionId,
              currentStudentId,
              eventType,
              rssi
            );

            if (cancelled) return;

            insideRef.current = true;
            weakSinceRef.current = null;

            setState((previous) => ({
              ...previous,
              inside: true,
              scanning: true,
              rssi,
              lastEvent: eventType,
              error: null,
            }));

            console.log(`[STARS] CHECK-IN SUCCESS: ${eventType}, RSSI: ${rssi}`);
          } catch (error: unknown) {
            const message =
              error instanceof Error
                ? error.message
                : "Unable to record attendance.";

            if (!cancelled) {
              setState((previous) => ({
                ...previous,
                error: message,
              }));
            }

            console.error("[STARS] Check-in failed:", message);
          } finally {
            processingRef.current = false;
          }

          return;
        }

        // --------------------------------
        // STUDENT EXIT MONITORING
        // --------------------------------

        if (!isInside) {
          if (weakSinceRef.current === null) {
            weakSinceRef.current = now;
          }

          const weakDuration = now - weakSinceRef.current;

          if (wasInside && weakDuration >= EXIT_DEBOUNCE_MS) {
            processingRef.current = true;

            try {
              console.log("[STARS] Processing confirmed exit...");

              await studentAttendanceRepository.logPresence(
                sessionId,
                currentStudentId,
                "exit",
                rssi ?? -100
              );

              if (cancelled) return;

              insideRef.current = false;
              weakSinceRef.current = null;

              setState((previous) => ({
                ...previous,
                inside: false,
                scanning: true,
                lastEvent: "exit",
                error: null,
              }));

              console.log("[STARS] CHECK-OUT SUCCESS.");
            } catch (error: unknown) {
              const message =
                error instanceof Error
                  ? error.message
                  : "Unable to record student exit.";

              if (!cancelled) {
                setState((previous) => ({
                  ...previous,
                  error: message,
                }));
              }

              console.error("[STARS] Exit failed:", message);
            } finally {
              processingRef.current = false;
            }
          }
        } else {
          weakSinceRef.current = null;
        }
      }, SCAN_TICK_MS);
    }

    // ========================================
    // APP FOREGROUND / BACKGROUND HANDLING
    // ========================================

    appStateSubscription = AppState.addEventListener("change", (next) => {
      if (next === "active" && !cancelled) {
        console.log("[STARS] App active again, refreshing scan.");

        // Force the refresh even if the cooldown has not elapsed.
        lastSoftRestartAt = 0;
        softRestartScan("app returned to foreground");
      }
    });

    // ========================================
    // INITIALIZE
    // ========================================

    startAttendanceMonitor();
    void startScan();

    // ========================================
    // CLEANUP
    // ========================================

    return () => {
      console.log("[STARS] Stopping scanner...");

      cancelled = true;
      generation++;

      if (tickTimer) {
        clearInterval(tickTimer);
        tickTimer = null;
      }

      if (restartTimer) {
        clearTimeout(restartTimer);
        restartTimer = null;
      }

      appStateSubscription?.remove();
      appStateSubscription = null;

      disposeCurrentManager();

      console.log("[STARS] Scanner cleanup completed.");
    };
  }, [activeSessionId, studentId]);

  return state;
}