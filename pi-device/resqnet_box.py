#!/usr/bin/env python3
"""
RESQNET NGO Hardware Box Service for Raspberry Pi.

Controls status LEDs, active 3.3V buzzer, physical accept push-button,
and optional SX1278 SPI hardware probe (STRICTLY standby/read-only, NO RF TX).
"""

import argparse
import json
import os
import sys
import time
import threading
from pathlib import Path
from typing import Any, Dict, Optional

# BCM Pin Assignments
PIN_RED_LED = 17
PIN_AMBER_LED = 27
PIN_GREEN_LED = 22
PIN_BUZZER = 18
PIN_BUTTON = 16

# SX1278 LoRa SPI0 Pins (optional --probe-radio only; NO RF TX)
PIN_LORA_NSS = 8
PIN_LORA_RESET = 25
PIN_LORA_DIO0 = 24

PACKET_KEYS = (
    "request_id",
    "incident",
    "emergency",
    "headcount",
    "injuries",
    "mobility",
    "status",
)


def crc16_ccitt_false(data: bytes) -> int:
    """Compute CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF)."""
    crc = 0xFFFF
    for b in data:
        crc ^= b << 8
        for _ in range(8):
            if crc & 0x8000:
                crc = ((crc << 1) ^ 0x1021) & 0xFFFF
            else:
                crc = (crc << 1) & 0xFFFF
    return crc


def build_emergency_packet(fields: Dict[str, Any]) -> Dict[str, Any]:
    """Build compact deterministic 7-field JSON packet, UTF-8 bytes, hex, and CRC16."""
    ordered = {k: fields.get(k) for k in PACKET_KEYS}
    compact_json = json.dumps(ordered, separators=(",", ":"), ensure_ascii=False)
    raw_bytes = compact_json.encode("utf-8")
    hex_grouped = " ".join(f"{b:02X}" for b in raw_bytes)
    crc = crc16_ccitt_false(raw_bytes)
    return {
        "json": compact_json,
        "bytes": raw_bytes,
        "byte_length": len(raw_bytes),
        "hex_grouped": hex_grouped,
        "crc16_hex": f"0x{crc:04X}",
    }


def format_packet_block(fields: Dict[str, Any], pkt: Dict[str, Any]) -> str:
    border = "=" * 72
    return "\n".join(
        [
            "",
            border,
            f"  RESQNET ESCALATED EMERGENCY PACKET READY ({fields.get('request_id')})",
            border,
            f"  Compact JSON : {pkt['json']}",
            f"  Byte Length  : {pkt['byte_length']} bytes (UTF-8)",
            f"  CRC-16/CCITT : {pkt['crc16_hex']} (poly=0x1021, init=0xFFFF)",
            f"  Hex Payload  : {pkt['hex_grouped']}",
            "  RF TRANSMISSION DISABLED: packet prepared only, not transmitted",
            border,
            "",
        ]
    )


class PrintedIdStore:
    def __init__(self, file_path: Path):
        self.path = file_path
        self.ids = self._load()

    def _load(self) -> set:
        if not self.path.exists():
            return set()
        try:
            lines = self.path.read_text(encoding="utf-8").splitlines()
            return {ln.strip() for ln in lines if ln.strip()}
        except Exception:
            return set()

    def has(self, request_id: str) -> bool:
        return request_id in self.ids

    def add(self, request_id: str) -> None:
        if request_id in self.ids:
            return
        self.ids.add(request_id)
        try:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            with self.path.open("a", encoding="utf-8") as f:
                f.write(request_id + "\n")
        except Exception as exc:
            print(f"[WARN] Could not persist printed ID {request_id}: {exc}", file=sys.stderr)


class BoxHardware:
    """Thin wrapper over gpiozero outputs and debounced input."""

    def __init__(self, on_button_press=None):
        from gpiozero import Button, Buzzer, LED

        self.red = LED(PIN_RED_LED)
        self.amber = LED(PIN_AMBER_LED)
        self.green = LED(PIN_GREEN_LED)
        self.buzzer = Buzzer(PIN_BUZZER)
        self.button = Button(PIN_BUTTON, pull_up=True, bounce_time=0.05)

        self._current_led = None
        self._current_buzzer = None
        if on_button_press is not None:
            self.button.when_pressed = on_button_press

    def apply_outputs(self, led_state: str, buzzer_on: bool) -> None:
        if led_state != self._current_led:
            self.red.on() if led_state == "RED" else self.red.off()
            self.amber.on() if led_state == "AMBER" else self.amber.off()
            self.green.on() if led_state == "GREEN" else self.green.off()
            self._current_led = led_state

        if buzzer_on != self._current_buzzer:
            self.buzzer.on() if buzzer_on else self.buzzer.off()
            self._current_buzzer = buzzer_on

    def all_off(self) -> None:
        self.apply_outputs("OFF", False)

    def close(self) -> None:
        self.all_off()
        for dev in (self.red, self.amber, self.green, self.buzzer, self.button):
            try:
                dev.close()
            except Exception:
                pass


def run_hardware_test() -> int:
    print("[TEST] Cycling RED -> AMBER -> GREEN LEDs and active buzzer...")
    hw = BoxHardware()
    try:
        for state in ("RED", "AMBER", "GREEN"):
            print(f"  LED -> {state}")
            hw.apply_outputs(state, False)
            time.sleep(0.8)
        print("  BUZZER -> ON (0.3s)")
        hw.apply_outputs("OFF", True)
        time.sleep(0.3)
        hw.all_off()
        print("[TEST] Hardware check passed.")
        return 0
    finally:
        hw.close()


def post_event(base_url: str, token: str, evt_type: str, request_id: str, detail: str) -> None:
    import requests
    try:
        requests.post(
            f"{base_url}/api/device/event",
            headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
            json={"type": evt_type, "request_id": request_id, "detail": detail},
            timeout=3.0,
        )
    except Exception as exc:
        print(f"[WARN] Failed to post {evt_type} event: {exc}", file=sys.stderr)


def run_radio_probe(base_url: str, token: str) -> int:
    """
    Read SX1278 RegVersion (0x42, expect 0x12) and verify FIFO roundtrip in STANDBY mode.
    STRICT SAFETY: NEVER sets TX mode (0x83) or calls any transmit function.
    """
    try:
        import spidev
        from gpiozero import DigitalOutputDevice
    except ImportError as exc:
        print(f"[PROBE] Missing SPI/GPIO library: {exc}", file=sys.stderr)
        return 1

    reset_pin = DigitalOutputDevice(PIN_LORA_RESET, initial_value=True)
    spi = spidev.SpiDev()
    try:
        # Hardware reset pulse
        reset_pin.off()
        time.sleep(0.01)
        reset_pin.on()
        time.sleep(0.02)

        spi.open(0, 0)  # SPI0 CE0 (BCM 8)
        spi.max_speed_hz = 500000
        spi.mode = 0

        def read_reg(addr: int) -> int:
            resp = spi.xfer2([addr & 0x7F, 0x00])
            return resp[1]

        def write_reg(addr: int, val: int) -> None:
            spi.xfer2([addr | 0x80, val & 0xFF])

        reg_version = read_reg(0x42)
        print(f"[PROBE] SX1278 RegVersion (0x42) = 0x{reg_version:02X} (expected 0x12)")

        # Put SX1278 strictly in LoRa SLEEP (0x80) then LoRa STANDBY (0x81) — NEVER TX
        write_reg(0x01, 0x80)
        time.sleep(0.01)
        write_reg(0x01, 0x81)
        time.sleep(0.01)
        op_mode = read_reg(0x01)

        # Write compact probe payload into FIFO (0x00) and read back in STANDBY
        sample = b'{"probe":"RESQNET_STANDBY"}'
        write_reg(0x0E, 0x00)  # RegFifoTxBaseAddr = 0x00
        write_reg(0x0D, 0x00)  # RegFifoAddrPtr = 0x00
        for b in sample:
            write_reg(0x00, b)

        write_reg(0x0D, 0x00)  # Rewind FIFO pointer to 0x00 to read back
        read_back = bytes(read_reg(0x00) for _ in range(len(sample)))
        fifo_ok = read_back == sample

        # Return to SLEEP mode
        write_reg(0x01, 0x80)

        detail = (
            f"RegVersion=0x{reg_version:02X}, OpMode=0x{op_mode:02X}, "
            f"FIFO_roundtrip={'OK' if fifo_ok else 'MISMATCH'}, RF_TX=DISABLED"
        )
        print(f"[PROBE] {detail}")
        if base_url and token:
            post_event(base_url, token, "radio_probe", "DEVICE", detail)

        return 0 if reg_version == 0x12 else 2
    finally:
        try:
            spi.close()
        except Exception:
            pass
        try:
            reset_pin.close()
        except Exception:
            pass


def main() -> int:
    parser = argparse.ArgumentParser(description="RESQNET Raspberry Pi NGO Box Client")
    parser.add_argument("--test-hardware", action="store_true", help="Cycle LEDs and buzzer then exit")
    parser.add_argument("--probe-radio", action="store_true", help="Read SX1278 RegVersion & FIFO in STANDBY (no TX)")
    args = parser.parse_args()

    base_url = os.environ.get("BASE_URL", "").strip().rstrip("/")
    token = os.environ.get("DEVICE_TOKEN", "").strip()
    poll_interval = float(os.environ.get("POLL_INTERVAL", "1"))
    printed_file = Path(os.environ.get("PRINTED_IDS_FILE", "./printed_requests.txt"))

    if args.test_hardware:
        return run_hardware_test()

    if args.probe_radio:
        return run_radio_probe(base_url, token)

    if not base_url or not token:
        print("[FATAL] BASE_URL and DEVICE_TOKEN environment variables are required.", file=sys.stderr)
        return 1

    import requests
    session = requests.Session()
    session.headers.update({"Authorization": f"Bearer {token}"})

    state_lock = threading.Lock()
    latest_state: Dict[str, Any] = {"led": "OFF", "buzzer": False, "request": None}

    def on_button_pressed():
        with state_lock:
            cur_led = latest_state.get("led")
            req_obj = latest_state.get("request")
        if cur_led == "RED" and req_obj and req_obj.get("id"):
            req_id = req_obj["id"]
            print(f"[BTN] Physical button pressed on RED -> POST /api/device/accept ({req_id})")
            try:
                resp = session.post(
                    f"{base_url}/api/device/accept",
                    json={"request_id": req_id},
                    timeout=3.0,
                )
                print(f"[BTN] Accept response: HTTP {resp.status_code} {resp.text[:160]}")
            except Exception as exc:
                print(f"[BTN] Accept request failed: {exc}", file=sys.stderr)

    hw = BoxHardware(on_button_press=on_button_pressed)
    printed_store = PrintedIdStore(printed_file)
    last_ok_time = time.monotonic()
    offline_logged = False

    print(f"[PI-BOX] Started polling {base_url}/api/device/state every {poll_interval}s")

    try:
        while True:
            loop_start = time.monotonic()
            state: Optional[Dict[str, Any]] = None

            # Poll with quick retry on transient timeout
            for attempt in range(2):
                try:
                    resp = session.get(f"{base_url}/api/device/state", timeout=2.5)
                    if resp.status_code == 200:
                        state = resp.json()
                        last_ok_time = time.monotonic()
                        offline_logged = False
                        break
                    else:
                        print(f"[WARN] /api/device/state HTTP {resp.status_code}: {resp.text[:120]}")
                except Exception as exc:
                    if attempt == 1:
                        print(f"[WARN] Poll failed: {exc}")

            if state is not None:
                led = str(state.get("led", "OFF"))
                buzzer = bool(state.get("buzzer", False))
                with state_lock:
                    latest_state = state

                hw.apply_outputs(led, buzzer)

                pkt_fields = state.get("packet_fields")
                if isinstance(pkt_fields, dict) and pkt_fields.get("request_id"):
                    req_id = str(pkt_fields["request_id"])
                    if not printed_store.has(req_id):
                        pkt = build_emergency_packet(pkt_fields)
                        print(format_packet_block(pkt_fields, pkt), flush=True)
                        printed_store.add(req_id)
                        post_event(
                            base_url,
                            token,
                            "packet_formed",
                            req_id,
                            f"Prepared {pkt['byte_length']}-byte UTF-8 packet CRC={pkt['crc16_hex']} (RF TX disabled)",
                        )
            else:
                if time.monotonic() - last_ok_time >= 5.0:
                    hw.all_off()
                    with state_lock:
                        latest_state = {"led": "OFF", "buzzer": False, "request": None}
                    if not offline_logged:
                        print("OFFLINE", flush=True)
                        offline_logged = True

            elapsed = time.monotonic() - loop_start
            sleep_for = max(0.05, poll_interval - elapsed)
            time.sleep(sleep_for)
    except KeyboardInterrupt:
        print("\n[PI-BOX] Shutting down cleanly...")
        return 0
    finally:
        hw.close()


if __name__ == "__main__":
    sys.exit(main())
