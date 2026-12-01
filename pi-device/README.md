# RESQNET Raspberry Pi NGO Box (`pi-device/`)

Python 3 client for NGO1's physical alert box (LEDs, buzzer, accept button, and optional read-only SX1278 standby probe).

## GPIO Wiring (BCM Pinout)

| Component | BCM Pin | Physical Pin | Notes |
|---|---|---|---|
| Red LED (+ resistor) | GPIO 17 | Pin 11 | Lit on incoming `BROADCAST` (`NEW`) |
| Amber LED (+ resistor) | GPIO 27 | Pin 13 | Lit on `ESCALATED` + packet printed |
| Green LED (+ resistor) | GPIO 22 | Pin 15 | Lit on `ACCEPTED` by this NGO |
| Active 3.3V Buzzer | GPIO 18 | Pin 12 | Sounds while `led == RED` |
| Accept Push-Button | GPIO 16 | Pin 36 | Wired between GPIO 16 and GND (internal pull-up, 50ms debounce) |
| SX1278 `NSS` (optional) | GPIO 8 (SPI0 CE0) | Pin 24 | Probe only (no RF TX) |
| SX1278 `RESET` | GPIO 25 | Pin 22 | Reset pulse during `--probe-radio` |
| SX1278 `DIO0` | GPIO 24 | Pin 18 | Reserved |

## Setup on Raspberry Pi OS

```bash
mkdir -p ~/resqnet-box && cd ~/resqnet-box
# Copy pi-device/* files into ~/resqnet-box
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

Create `/home/pi/resqnet-box/.env`:
```env
BASE_URL=https://your-resqnet-host
DEVICE_TOKEN=your_ngo1_device_token_matching_hashed_db_entry
POLL_INTERVAL=1
```

## Testing Flags

1. Cycle LEDs & buzzer:
   ```bash
   python3 resqnet_box.py --test-hardware
   ```
2. Optional SX1278 SPI standby verification (NO RF transmission):
   ```bash
   # Ensure SPI is enabled in raspi-config
   python3 resqnet_box.py --probe-radio
   ```

## Run Interactively (SSH Terminal for Demo)

```bash
set -a && source .env && set +a
python3 resqnet_box.py
```
When an incident escalates after 15 seconds, the Amber LED lights up and the compact 7-field JSON packet, byte count, uppercase hex bytes, and CRC-16/CCITT-FALSE checksum are printed directly to stdout with `RF TRANSMISSION DISABLED: packet prepared only, not transmitted`.

## Install as `systemd` Service

```bash
sudo cp resqnet-box.service /etc/systemd/system/resqnet-box.service
sudo systemctl daemon-reload
sudo systemctl enable --now resqnet-box
journalctl -u resqnet-box -f
```
