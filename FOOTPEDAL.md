# PowerScribe One RP2040 Consolidation Reference: VEC Footpedal (`05F3:00FF`) & Nuance PowerMic II (`0554:1001`)

## 1. Multi-Profile USB Composite Architecture

To prevent USB VID/PID conflicts when a physical Nuance PowerMic is attached while also delivering byte-accurate standalone PowerMic II emulation verified against USBPcap (`socialcrit/qmk-dictation-hid`), the firmware provides three dictation-ready profiles selectable via the Web Configurator **Emulated device type** dropdown:

| Emulated Device Type | USB VID : PID / `bcdDevice` | Manufacturer / Product | Interface 0 (`EP 0x81`) | Interface 1 (`EP 0x82`) | Interface 2 (`EP 0x83`) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Mode 0 (Default)**: Mouse & keyboard (VEC Footpedal) | `0x05F3 : 0x00FF` / `0x0100` | `"VEC"` / `"VEC USB Footpedal"` | 29-byte Report-ID-less VEC Footpedal (2-byte reports: `[01 00]` L, `[02 00]` M, `[04 00]` R) | Clean Keyboard / Mouse / Consumer Control (no leaked internal reports) | WebHID Configurator & Monitor (`0xFF00`) |
| **Mode 6**: Nuance PowerMic II + Mouse & keyboard (with Web Config) | `0x0554 : 0x1001` / `0x0204` | `"Dictaphone Corporation"` / `"PowerMicII-NS"` | Genuine 64-byte Report-ID-less PowerMic II (3-byte Input `[00, lo, hi]`, 1-byte Output LED, 39-byte Feature report; 4-byte EP / 10ms poll) | Strict Keyboard + Mouse ONLY (no Consumer Control) | WebHID Configurator & Monitor (`0xFF00`) |
| **Mode 7**: Nuance PowerMic II Strict (No Web Config — PowerScribe recommended) | `0x0554 : 0x1001` / `0x0204` | `"Dictaphone Corporation"` / `"PowerMicII-NS"` | Genuine 64-byte Report-ID-less PowerMic II (4-byte EP / 10ms poll) | Strict Keyboard + Mouse ONLY (no Consumer Control) | **Omitted** (2 USB interfaces total) |

### Why Strict Mode 7 Exists (PowerScribe Multi-Collection Bug)
PowerScribe enumerates *every* non-exclusive HID top-level collection under `VID 0x0554` and can stop responding to PowerMic buttons if extra vendor or media collections (such as Web Config `0xFF00` or Consumer Control `0x0C`) are exposed. Windows locks Keyboard (`0x01/0x06`) and Mouse (`0x01/0x02`) exclusively, so Mode 7 exposes **only** Interface 0 (genuine 64-byte PowerMic II) and Interface 1 (strict Keyboard + Mouse).

### Re-Entering Web Config From Strict Mode 7
Mode 7 hides Interface 2 by default. To temporarily re-expose Web Config without reflashing or erasing saved mappings:
1. Press **Left Ctrl + Right Ctrl + Left Shift + Escape** simultaneously on any keyboard plugged into HID Remapper, **OR**
2. Trigger any input mapped to **`Open Web Config Mode` (`0xFFF70001`)**.

The RP2040 performs a brief USB soft-disconnect/reconnect (`250 ms`) and enumerates temporarily with Mode 6's 3-interface descriptor so you can open the Web Configurator, edit/save settings, or switch modes. Power-cycling returns cleanly to your saved Strict Mode 7 configuration.

---

## 2. PowerMic Recording LED Feedback & Feature Report Handling

- **1-Byte Output Report (`HID_REPORT_TYPE_OUTPUT`, Bit 0 = `0x01`)**: Sent by PowerScribe over the USB control endpoint whenever dictation recording is active.
  - Holds the RP2040 onboard LED solidly ON while recording is active (returning to normal activity blinking when recording stops).
  - Exposed inside HID Remapper as a binary source input usage **`PowerMic Record LED` (`0x0008004B`)**, allowing you to mirror recording status to an external GPIO tally LED, keyboard lock LED, or layer switch.
- **39-Byte Feature Report (`HID_REPORT_TYPE_FEATURE`)**: PowerScribe sends a 39-byte barcode-scanner probe starting with `0x08` during initialization. The firmware stores `SET_REPORT` payloads in a 39-byte RAM buffer and returns them on `GET_REPORT` so TinyUSB never stalls the control endpoint.

---

## 3. Native USB Host Input Support (`firmware/src/quirks.cc`)

When plugging a physical **Nuance PowerMic II/III (`0554:1001`)** or **VEC USB Footpedal (`05F3:00FF`)** into HID Remapper's USB Host port, `apply_quirks()` automatically maps their raw input bits into non-colliding source usages:
- **Physical Nuance PowerMic II/III (`0554:1001`)**: Decodes all **14 descriptor button bits** (`bitpos 8..21` on `report_id = 0`) into `0x00090014`–`0x00090021`.
- **Physical VEC USB Footpedal (`05F3:00FF`)**: Decodes the **3 pedal bits** (`bitpos 0..2` on `report_id = 0`) into `0x00090011`–`0x00090013` and removes the default `0x00090001`–`0x00090003` mouse button collision.

---

## 4. Complete Usage & Bitmask Reference

### A. VEC USB Footpedal (`REPORT_ID_PEDAL = 9`, Modes 0–5)
- **`0x00090011`**: Footpedal left (`Button 17`) → Wire `[01, 00]`
- **`0x00090012`**: Footpedal middle (`Button 18`) → Wire `[02, 00]`
- **`0x00090013`**: Footpedal right (`Button 19`) → Wire `[04, 00]`

### B. Nuance PowerMic II (`REPORT_ID_POWERMIC = 10`, Modes 6 & 7 — All 14 Descriptor Buttons)
| Button Name | Usage Code | Bit Position (`report_id = 0`) | 16-bit Button Mask | Wire Bytes (`[B0, B1, B2]`) |
| :--- | :--- | :--- | :--- | :--- |
| **PowerMic Transcribe (`T`)** | `0x00090014` | `bitpos = 8` | `0x0001` | `[00, 01, 00]` |
| **PowerMic Tab Backward (`<|`)** | `0x00090015` | `bitpos = 9` | `0x0002` | `[00, 02, 00]` |
| **PowerMic Dictate (`Record`)** | `0x00090016` | `bitpos = 10` | `0x0004` | `[00, 04, 00]` |
| **PowerMic Tab Forward (`|>`)** | `0x00090017` | `bitpos = 11` | `0x0008` | `[00, 08, 00]` |
| **PowerMic Rewind (`<<`)** | `0x00090018` | `bitpos = 12` | `0x0010` | `[00, 10, 00]` |
| **PowerMic Fast Forward (`>>`)** | `0x00090019` | `bitpos = 13` | `0x0020` | `[00, 20, 00]` |
| **PowerMic Stop / Play** | `0x0009001A` | `bitpos = 14` | `0x0040` | `[00, 40, 00]` |
| **PowerMic Custom Left (`L Dot`)** | `0x0009001B` | `bitpos = 15` | `0x0080` | `[00, 80, 00]` |
| **PowerMic Enter / Select (`Check`)** | `0x0009001C` | `bitpos = 16` | `0x0100` | `[00, 00, 01]` |
| **PowerMic Custom Right (`R Dot`)** | `0x0009001D` | `bitpos = 17` | `0x0200` | `[00, 00, 02]` |
| **PowerMic Button 11 (`L Mouse / Trigger`)** | `0x0009001E` | `bitpos = 18` | `0x0400` | `[00, 00, 04]` |
| **PowerMic Button 12 (`R Mouse`)** | `0x0009001F` | `bitpos = 19` | `0x0800` | `[00, 00, 08]` |
| **PowerMic Button 13** | `0x00090020` | `bitpos = 20` | `0x1000` | `[00, 00, 10]` |
| **PowerMic Button 14** | `0x00090021` | `bitpos = 21` | `0x2000` | `[00, 00, 20]` |

### C. Special PowerMic Control Usages
- **`0x0008004B`** (Source): **PowerMic Record LED** (`1` while PowerScribe recording light is ON, `0` when OFF)
- **`0xFFF70001`** (Target): **Open Web Config Mode** (temporarily re-exposes Interface 2 Web Config from Strict Mode 7 via USB reconnect)

---

## 5. Genuine 64-Byte PowerMic II HID Report Descriptor (USBPcap Verified)

```c
const uint8_t powermic_report_descriptor[64] = {
    0x05, 0x01,        // Usage Page (Generic Desktop Ctrls)
    0x09, 0x00,        // Usage (Undefined)
    0xA1, 0x01,        // Collection (Application)
    0x05, 0x08,        //   Usage Page (LEDs)
    0x09, 0x4B,        //   Usage (Generic Indicator)
    0x15, 0x00,        //   Logical Minimum (0)
    0x25, 0x01,        //   Logical Maximum (1)
    0x95, 0x08,        //   Report Count (8)
    0x75, 0x01,        //   Report Size (1)
    0x91, 0x02,        //   Output (Data,Var,Abs)
    0x05, 0x09,        //   Usage Page (Button)
    0x15, 0x00,        //   Logical Minimum (0)
    0x25, 0x01,        //   Logical Maximum (1)
    0x75, 0x01,        //   Report Size (1)
    0x95, 0x08,        //   Report Count (8)
    0x81, 0x01,        //   Input (Const,Ary,Abs)
    0x19, 0x01,        //   Usage Minimum (Button 1 - Transcribe)
    0x29, 0x0E,        //   Usage Maximum (Button 14)
    0x15, 0x00,        //   Logical Minimum (0)
    0x25, 0x01,        //   Logical Maximum (1)
    0x95, 0x0E,        //   Report Count (14)
    0x81, 0x02,        //   Input (Data,Var,Abs)
    0x95, 0x02,        //   Report Count (2)
    0x81, 0x01,        //   Input (Const,Ary,Abs)
    0x05, 0xFF,        //   Usage Page (Vendor Defined 0xFF)
    0x09, 0x00,        //   Usage (0x00)
    0x15, 0x00,        //   Logical Minimum (0)
    0x26, 0xFF, 0x00,  //   Logical Maximum (255)
    0x75, 0x08,        //   Report Size (8)
    0x95, 0x27,        //   Report Count (39)
    0xB1, 0x00,        //   Feature (Data,Ary,Abs)
    0xC0               // End Collection
};
```
