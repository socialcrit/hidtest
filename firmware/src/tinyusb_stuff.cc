/*
 * The MIT License (MIT)
 *
 * Copyright (c) 2022 Jacek Fedorynski
 * Copyright (c) 2019 Ha Thach (tinyusb.org)
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in
 * all copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
 * THE SOFTWARE.
 *
 */

#include <cstring>
#include <tusb.h>
#include <device/usbd_pvt.h>

#include "activity_led.h"
#include "config.h"
#include "globals.h"
#include "our_descriptor.h"
#include "platform.h"
#include "remapper.h"

// VEC / PI Engineering VEC Infinity Footpedal identification
#define USB_VID 0x05F3
#define USB_PID 0x00FF

// Fresh temporary USB identity used when recovering Web Config from Strict PowerMic Modes 7 & 8
// so Windows never serves a stale cached 0554:1001 composite descriptor without MI_02.
#define RECOVERY_USB_VID 0xCAFE
#define RECOVERY_USB_PID 0xBAF2

enum {
    ITF_NUM_PEDAL = 0,   // Interface 0: VEC Foot Pedal or PowerMic II (Modes 0-6 & recovery)
    ITF_NUM_HID,         // Interface 1: Keyboard / Mouse (Modes 0-6 & recovery)
    ITF_NUM_CONFIG,      // Interface 2: Web Config (0xFF00) - omitted in Strict Modes 7 & 8
    ITF_NUM_TOTAL
};

#define EPNUM_PEDAL      0x81
#define EPNUM_HID        0x82
#define EPNUM_CONFIG     0x83
#define EPNUM_AUDIO_OUT  0x04
#define EPNUM_AUDIO_IN   0x84
#define EPNUM_CDC_NOTIF  0x85
#define EPNUM_CDC_OUT    0x06
#define EPNUM_CDC_IN     0x86

static constexpr uint8_t CDC_SYNC0 = 0xA5;
static constexpr uint8_t CDC_SYNC1 = 0x5A;
static constexpr uint8_t CDC_MSG_SET_FEATURE = 0x01;  // Host -> Device: + CONFIG_SIZE bytes
static constexpr uint8_t CDC_MSG_GET_FEATURE = 0x02;  // Host -> Device: 0 bytes
static constexpr uint8_t CDC_MSG_SET_ACK = 0x81;      // Device -> Host: + 1 status byte (0x00)
static constexpr uint8_t CDC_MSG_GET_RESP = 0x82;     // Device -> Host: + CONFIG_SIZE bytes
static constexpr uint8_t CDC_MSG_MONITOR = 0x83;      // Device -> Host: + 63 bytes monitor payload
static constexpr uint8_t CDC_MSG_GET_EMPTY = 0x84;    // Device -> Host: + 1 status byte (0x00)

enum class CdcRxState : uint8_t {
    WAIT_SYNC0,
    WAIT_SYNC1,
    WAIT_TYPE,
    WAIT_SET_PAYLOAD,
};

static CdcRxState cdc_rx_state = CdcRxState::WAIT_SYNC0;
static uint8_t cdc_rx_buf[CONFIG_SIZE] = { 0 };
static uint8_t cdc_rx_pos = 0;
static bool cdc_ack_pending = false;
static bool cdc_get_report_pending = false;

static void cdc_reset_state() {
    cdc_rx_state = CdcRxState::WAIT_SYNC0;
    cdc_rx_pos = 0;
    cdc_ack_pending = false;
    cdc_get_report_pending = false;
}

static void cdc_flush_pending_tx() {
    if (cdc_ack_pending && (tud_cdc_write_available() >= 4u)) {
        uint8_t ack[4] = { CDC_SYNC0, CDC_SYNC1, CDC_MSG_SET_ACK, 0x00 };
        tud_cdc_write(ack, sizeof(ack));
        tud_cdc_write_flush();
        cdc_ack_pending = false;
    }

    if (cdc_get_report_pending && !need_to_persist_config &&
        (tud_cdc_write_available() >= (uint32_t) (3 + CONFIG_SIZE))) {
        uint8_t resp[CONFIG_SIZE] = { 0 };
        uint16_t len = handle_get_report1(REPORT_ID_CONFIG, resp, CONFIG_SIZE);
        if (len == CONFIG_SIZE) {
            uint8_t hdr[3] = { CDC_SYNC0, CDC_SYNC1, CDC_MSG_GET_RESP };
            tud_cdc_write(hdr, sizeof(hdr));
            tud_cdc_write(resp, CONFIG_SIZE);
            tud_cdc_write_flush();
        } else {
            uint8_t empty[4] = { CDC_SYNC0, CDC_SYNC1, CDC_MSG_GET_EMPTY, 0x00 };
            tud_cdc_write(empty, sizeof(empty));
            tud_cdc_write_flush();
        }
        cdc_get_report_pending = false;
    }
}

void cdc_config_task() {
    if ((our_descriptor == nullptr) || !has_cdc_config_descriptor(our_descriptor->idx) || temp_config_override) {
        return;
    }

    cdc_flush_pending_tx();

    // Pause reading new frames while a reply is pending so replies never interleave
    // or overwrite last_config_command before the host receives its response.
    while (!cdc_ack_pending && !cdc_get_report_pending && (tud_cdc_available() > 0u)) {
        int32_t ch = tud_cdc_read_char();
        if (ch < 0) {
            break;
        }
        uint8_t b = (uint8_t) ch;
        switch (cdc_rx_state) {
            case CdcRxState::WAIT_SYNC0:
                if (b == CDC_SYNC0) {
                    cdc_rx_state = CdcRxState::WAIT_SYNC1;
                }
                break;
            case CdcRxState::WAIT_SYNC1:
                if (b == CDC_SYNC1) {
                    cdc_rx_state = CdcRxState::WAIT_TYPE;
                } else if (b != CDC_SYNC0) {
                    cdc_rx_state = CdcRxState::WAIT_SYNC0;
                }
                break;
            case CdcRxState::WAIT_TYPE:
                if (b == CDC_MSG_SET_FEATURE) {
                    cdc_rx_pos = 0;
                    cdc_rx_state = CdcRxState::WAIT_SET_PAYLOAD;
                } else if (b == CDC_MSG_GET_FEATURE) {
                    cdc_get_report_pending = true;
                    cdc_rx_state = CdcRxState::WAIT_SYNC0;
                } else if (b == CDC_SYNC0) {
                    cdc_rx_state = CdcRxState::WAIT_SYNC1;
                } else {
                    cdc_rx_state = CdcRxState::WAIT_SYNC0;
                }
                break;
            case CdcRxState::WAIT_SET_PAYLOAD:
                cdc_rx_buf[cdc_rx_pos++] = b;
                if (cdc_rx_pos >= CONFIG_SIZE) {
                    cdc_rx_pos = 0;
                    cdc_rx_state = CdcRxState::WAIT_SYNC0;
                    handle_set_report1(REPORT_ID_CONFIG, cdc_rx_buf, CONFIG_SIZE);
                    cdc_ack_pending = true;
                }
                break;
        }
    }

    cdc_flush_pending_tx();
}

bool cdc_send_monitor_report(const uint8_t* payload, uint16_t len) {
    if (!tud_cdc_connected()) {
        return false;
    }
    if (tud_cdc_write_available() < (uint32_t) (3 + len)) {
        return false;
    }
    uint8_t hdr[3] = { CDC_SYNC0, CDC_SYNC1, CDC_MSG_MONITOR };
    tud_cdc_write(hdr, sizeof(hdr));
    tud_cdc_write(payload, len);
    tud_cdc_write_flush();
    return true;
}

void tud_cdc_line_state_cb(uint8_t itf, bool dtr, bool rts) {
    (void) itf;
    (void) rts;
    if (!dtr) {
        cdc_reset_state();
        if ((our_descriptor != nullptr) && has_cdc_config_descriptor(our_descriptor->idx) && !temp_config_override) {
            monitor_enabled = false;
        }
    }
}

static uint8_t powermic_feature_report[39] = { 0 };

// Minimal USB Audio Class 1.0 (UAC1) stub driver for Mode 8 (Full Composite PowerMic II).
// Exposes genuine-layout Audio Control (Itf 0) + Speaker (Itf 1) + Microphone (Itf 2) so
// Windows usbaudio.sys binds and places PowerMic II HID at MI_03 (Interface 3).
// Endpoints 0x04 and 0x84 are opened ONCE in uac1_open() and never closed on SET_INTERFACE
// to avoid RP2040 USB DPRAM buffer exhaustion (dcd_rp2040 next_buffer_ptr).
CFG_TUSB_MEM_SECTION CFG_TUSB_MEM_ALIGN static uint8_t uac1_ctrl_buf[8] = { 0 };
CFG_TUSB_MEM_SECTION CFG_TUSB_MEM_ALIGN static uint8_t uac1_spk_buf[32] = { 0 };
CFG_TUSB_MEM_SECTION CFG_TUSB_MEM_ALIGN static uint8_t uac1_mic_silence[32] = { 0 };
CFG_TUSB_MEM_SECTION CFG_TUSB_MEM_ALIGN static uint8_t uac1_alt_setting[3] = { 0, 0, 0 };
static bool uac1_spk_streaming = false;
static bool uac1_mic_streaming = false;
static bool uac1_spk_active = false;
static bool uac1_mic_active = false;
static uint8_t uac1_mute[2] = { 0, 0 };      // [0] = Unit 5 (Speaker), [1] = Unit 6 (Mic)
static int16_t uac1_volume[2] = { 0, 0 };    // 1/256 dB, 0 = 0 dB

static void uac1_reset_state() {
    uac1_alt_setting[0] = 0;
    uac1_alt_setting[1] = 0;
    uac1_alt_setting[2] = 0;
    uac1_spk_streaming = false;
    uac1_mic_streaming = false;
    uac1_spk_active = false;
    uac1_mic_active = false;
    uac1_mute[0] = 0;
    uac1_mute[1] = 0;
    uac1_volume[0] = 0;
    uac1_volume[1] = 0;
    memset(uac1_mic_silence, 0, sizeof(uac1_mic_silence));
}

static void uac1_init(void) {
    uac1_reset_state();
}

static bool uac1_deinit(void) {
    uac1_reset_state();
    return true;
}

static void uac1_reset(uint8_t rhport) {
    (void) rhport;
    uac1_reset_state();
}

static uint16_t uac1_open(uint8_t rhport, tusb_desc_interface_t const* desc_intf, uint16_t max_len) {
    if (desc_intf->bInterfaceClass != TUSB_CLASS_AUDIO) {
        return 0;
    }

    uint8_t const itf_num = desc_intf->bInterfaceNumber;
    uint8_t const* p_desc = (uint8_t const*) desc_intf;
    uint8_t const* desc_end = p_desc + max_len;

    p_desc = tu_desc_next(p_desc);
    while (p_desc < desc_end) {
        uint8_t desc_len = tu_desc_len(p_desc);
        uint8_t desc_type = tu_desc_type(p_desc);
        if (desc_len == 0) {
            break;
        }
        if (desc_type == TUSB_DESC_INTERFACE) {
            tusb_desc_interface_t const* next_itf = (tusb_desc_interface_t const*) p_desc;
            if (next_itf->bInterfaceNumber != itf_num) {
                break;
            }
        } else if (desc_type == TUSB_DESC_INTERFACE_ASSOCIATION) {
            break;
        } else if (desc_type == TUSB_DESC_ENDPOINT) {
            tusb_desc_endpoint_t const* desc_ep = (tusb_desc_endpoint_t const*) p_desc;
            TU_ASSERT(usbd_edpt_open(rhport, desc_ep), 0);
        }
        p_desc = tu_desc_next(p_desc);
    }

    return (uint16_t) (p_desc - (uint8_t const*) desc_intf);
}

static bool uac1_control_xfer_cb(uint8_t rhport, uint8_t stage, tusb_control_request_t const* request) {
    if (request->bmRequestType_bit.type == TUSB_REQ_TYPE_STANDARD) {
        uint8_t itf = (uint8_t) (request->wIndex & 0xFF);
        if (request->bRequest == TUSB_REQ_GET_INTERFACE) {
            if (stage == CONTROL_STAGE_SETUP) {
                if (itf >= 3) {
                    return false;
                }
                return tud_control_xfer(rhport, request, &uac1_alt_setting[itf], 1);
            }
            return true;
        }
        if (request->bRequest == TUSB_REQ_SET_INTERFACE) {
            if (stage == CONTROL_STAGE_SETUP) {
                uint8_t alt = (uint8_t) (request->wValue & 0xFF);
                if (itf >= 3) {
                    return false;
                }
                if ((itf == 0) && (alt != 0)) {
                    return false;
                }
                if ((itf > 0) && (alt > 1)) {
                    return false;
                }
                uac1_alt_setting[itf] = alt;
                if (itf == 1) {
                    uac1_spk_streaming = (alt == 1);
                    if (uac1_spk_streaming && !uac1_spk_active && !usbd_edpt_busy(rhport, EPNUM_AUDIO_OUT)) {
                        uac1_spk_active = usbd_edpt_xfer(rhport, EPNUM_AUDIO_OUT, uac1_spk_buf, sizeof(uac1_spk_buf));
                    }
                } else if (itf == 2) {
                    uac1_mic_streaming = (alt == 1);
                    if (uac1_mic_streaming && !uac1_mic_active && !usbd_edpt_busy(rhport, EPNUM_AUDIO_IN)) {
                        uac1_mic_active = usbd_edpt_xfer(rhport, EPNUM_AUDIO_IN, uac1_mic_silence, sizeof(uac1_mic_silence));
                    }
                }
                return tud_control_status(rhport, request);
            }
            return true;
        }
        return false;
    }

    if (request->bmRequestType_bit.type == TUSB_REQ_TYPE_CLASS) {
        uint8_t cs = (uint8_t) (request->wValue >> 8);
        uint8_t unit_id = (uint8_t) (request->wIndex >> 8);
        if (stage == CONTROL_STAGE_SETUP) {
            if (request->wLength == 0) {
                return tud_control_status(rhport, request);
            }
            uint16_t len = (request->wLength <= sizeof(uac1_ctrl_buf)) ? request->wLength : sizeof(uac1_ctrl_buf);
            if (request->bmRequestType_bit.direction == TUSB_DIR_IN) {
                memset(uac1_ctrl_buf, 0, len);
                if ((unit_id == 5) || (unit_id == 6)) {
                    uint8_t idx = (unit_id == 6) ? 1 : 0;
                    if ((cs == 0x01) && (len >= 1)) {
                        // Mute control (GET_CUR)
                        uac1_ctrl_buf[0] = uac1_mute[idx];
                    } else if ((cs == 0x02) && (len >= 2)) {
                        // Volume control (1/256 dB signed)
                        int16_t val = 0;
                        if (request->bRequest == 0x81) {
                            val = uac1_volume[idx];       // GET_CUR
                        } else if (request->bRequest == 0x82) {
                            val = (int16_t) (-45 * 256);  // GET_MIN (-45 dB)
                        } else if (request->bRequest == 0x83) {
                            val = 0;                      // GET_MAX (0 dB)
                        } else if (request->bRequest == 0x84) {
                            val = 256;                    // GET_RES (1 dB)
                        }
                        uac1_ctrl_buf[0] = (uint8_t) (val & 0xFF);
                        uac1_ctrl_buf[1] = (uint8_t) ((val >> 8) & 0xFF);
                    }
                }
                return tud_control_xfer(rhport, request, uac1_ctrl_buf, len);
            } else {
                return tud_control_xfer(rhport, request, uac1_ctrl_buf, len);
            }
        } else if (stage == CONTROL_STAGE_DATA) {
            if ((request->bmRequestType_bit.direction == TUSB_DIR_OUT) && (request->bRequest == 0x01)) {
                if ((unit_id == 5) || (unit_id == 6)) {
                    uint8_t idx = (unit_id == 6) ? 1 : 0;
                    if ((cs == 0x01) && (request->wLength >= 1)) {
                        uac1_mute[idx] = uac1_ctrl_buf[0] & 0x01;
                    } else if ((cs == 0x02) && (request->wLength >= 2)) {
                        uac1_volume[idx] = (int16_t) ((uint16_t) uac1_ctrl_buf[0] | ((uint16_t) uac1_ctrl_buf[1] << 8));
                    }
                }
            }
            return true;
        }
        return true;
    }

    return false;
}

static bool uac1_xfer_cb(uint8_t rhport, uint8_t ep_addr, xfer_result_t result, uint32_t xferred_bytes) {
    (void) result;
    (void) xferred_bytes;
    if (ep_addr == EPNUM_AUDIO_OUT) {
        uac1_spk_active = false;
        if (uac1_spk_streaming && !usbd_edpt_busy(rhport, EPNUM_AUDIO_OUT)) {
            uac1_spk_active = usbd_edpt_xfer(rhport, EPNUM_AUDIO_OUT, uac1_spk_buf, sizeof(uac1_spk_buf));
        }
        return true;
    }
    if (ep_addr == EPNUM_AUDIO_IN) {
        uac1_mic_active = false;
        if (uac1_mic_streaming && !usbd_edpt_busy(rhport, EPNUM_AUDIO_IN)) {
            uac1_mic_active = usbd_edpt_xfer(rhport, EPNUM_AUDIO_IN, uac1_mic_silence, sizeof(uac1_mic_silence));
        }
        return true;
    }
    return true;
}

static usbd_class_driver_t const uac1_stub_driver = {
    .name = "UAC1",
    .init = uac1_init,
    .deinit = uac1_deinit,
    .reset = uac1_reset,
    .open = uac1_open,
    .control_xfer_cb = uac1_control_xfer_cb,
    .xfer_cb = uac1_xfer_cb,
    .sof = NULL,
};

extern "C" usbd_class_driver_t const* usbd_app_driver_get_cb(uint8_t* driver_count) {
    if ((our_descriptor != nullptr) && is_powermic_audio_composite_descriptor(our_descriptor->idx)) {
        *driver_count = 1;
        return &uac1_stub_driver;
    }
    *driver_count = 0;
    return NULL;
}

tusb_desc_device_t desc_device = {
    .bLength = sizeof(tusb_desc_device_t),
    .bDescriptorType = TUSB_DESC_DEVICE,
    .bcdUSB = 0x0200,
    .bDeviceClass = 0x00,
    .bDeviceSubClass = 0x00,
    .bDeviceProtocol = 0x00,
    .bMaxPacketSize0 = CFG_TUD_ENDPOINT0_SIZE,

    .idVendor = USB_VID,
    .idProduct = USB_PID,
    .bcdDevice = 0x0100,

    .iManufacturer = 0x01,
    .iProduct = 0x02,
    .iSerialNumber = 0x00,

    .bNumConfigurations = 0x01,
};

// All configuration descriptors below are pure compile-time .rodata constants; their HID
// wDescriptorLength fields are patched from our_descriptor lengths in tud_descriptor_configuration_cb()
// to guarantee exact length matching with zero C++ static initialization order hazards.
const uint8_t configuration_descriptor0[] = {
    TUD_CONFIG_DESCRIPTOR(1, ITF_NUM_TOTAL, 0, TUD_CONFIG_DESC_LEN + 3 * TUD_HID_DESC_LEN, TUSB_DESC_CONFIG_ATT_REMOTE_WAKEUP, 100),
    TUD_HID_DESCRIPTOR(ITF_NUM_PEDAL, 0, HID_ITF_PROTOCOL_NONE, 0, EPNUM_PEDAL, 8, 10),
    TUD_HID_DESCRIPTOR(ITF_NUM_HID, 0, HID_ITF_PROTOCOL_KEYBOARD, 0, EPNUM_HID, CFG_TUD_HID_EP_BUFSIZE, 1),
    TUD_HID_DESCRIPTOR(ITF_NUM_CONFIG, 0, HID_ITF_PROTOCOL_NONE, 0, EPNUM_CONFIG, CFG_TUD_HID_EP_BUFSIZE, 1),
};

const uint8_t configuration_descriptor1[] = {
    TUD_CONFIG_DESCRIPTOR(1, ITF_NUM_TOTAL, 0, TUD_CONFIG_DESC_LEN + 3 * TUD_HID_DESC_LEN, TUSB_DESC_CONFIG_ATT_REMOTE_WAKEUP, 100),
    TUD_HID_DESCRIPTOR(ITF_NUM_PEDAL, 0, HID_ITF_PROTOCOL_NONE, 0, EPNUM_PEDAL, 8, 10),
    TUD_HID_DESCRIPTOR(ITF_NUM_HID, 0, HID_ITF_PROTOCOL_KEYBOARD, 0, EPNUM_HID, CFG_TUD_HID_EP_BUFSIZE, 1),
    TUD_HID_DESCRIPTOR(ITF_NUM_CONFIG, 0, HID_ITF_PROTOCOL_NONE, 0, EPNUM_CONFIG, CFG_TUD_HID_EP_BUFSIZE, 1),
};

const uint8_t configuration_descriptor2[] = {
    TUD_CONFIG_DESCRIPTOR(1, ITF_NUM_TOTAL, 0, TUD_CONFIG_DESC_LEN + TUD_HID_DESC_LEN + TUD_HID_INOUT_DESC_LEN + TUD_HID_DESC_LEN, 0, 100),
    TUD_HID_DESCRIPTOR(ITF_NUM_PEDAL, 0, HID_ITF_PROTOCOL_NONE, 0, EPNUM_PEDAL, 8, 10),
    TUD_HID_INOUT_DESCRIPTOR(ITF_NUM_HID, 0, HID_ITF_PROTOCOL_NONE, 0, 0x02, EPNUM_HID, CFG_TUD_HID_EP_BUFSIZE, 1),
    TUD_HID_DESCRIPTOR(ITF_NUM_CONFIG, 0, HID_ITF_PROTOCOL_NONE, 0, EPNUM_CONFIG, CFG_TUD_HID_EP_BUFSIZE, 1),
};

const uint8_t configuration_descriptor3[] = {
    TUD_CONFIG_DESCRIPTOR(1, ITF_NUM_TOTAL, 0, TUD_CONFIG_DESC_LEN + 3 * TUD_HID_DESC_LEN, 0, 100),
    TUD_HID_DESCRIPTOR(ITF_NUM_PEDAL, 0, HID_ITF_PROTOCOL_NONE, 0, EPNUM_PEDAL, 8, 10),
    TUD_HID_DESCRIPTOR(ITF_NUM_HID, 0, HID_ITF_PROTOCOL_NONE, 0, EPNUM_HID, CFG_TUD_HID_EP_BUFSIZE, 1),
    TUD_HID_DESCRIPTOR(ITF_NUM_CONFIG, 0, HID_ITF_PROTOCOL_NONE, 0, EPNUM_CONFIG, CFG_TUD_HID_EP_BUFSIZE, 1),
};

const uint8_t configuration_descriptor4[] = {
    TUD_CONFIG_DESCRIPTOR(1, ITF_NUM_TOTAL, 0, TUD_CONFIG_DESC_LEN + TUD_HID_DESC_LEN + TUD_HID_INOUT_DESC_LEN + TUD_HID_DESC_LEN, 0, 100),
    TUD_HID_DESCRIPTOR(ITF_NUM_PEDAL, 0, HID_ITF_PROTOCOL_NONE, 0, EPNUM_PEDAL, 8, 10),
    TUD_HID_INOUT_DESCRIPTOR(ITF_NUM_HID, 0, HID_ITF_PROTOCOL_NONE, 0, 0x02, EPNUM_HID, CFG_TUD_HID_EP_BUFSIZE, 1),
    TUD_HID_DESCRIPTOR(ITF_NUM_CONFIG, 0, HID_ITF_PROTOCOL_NONE, 0, EPNUM_CONFIG, CFG_TUD_HID_EP_BUFSIZE, 1),
};

const uint8_t configuration_descriptor5[] = {
    TUD_CONFIG_DESCRIPTOR(1, ITF_NUM_TOTAL, 0, TUD_CONFIG_DESC_LEN + 3 * TUD_HID_DESC_LEN, 0, 100),
    TUD_HID_DESCRIPTOR(ITF_NUM_PEDAL, 0, HID_ITF_PROTOCOL_NONE, 0, EPNUM_PEDAL, 8, 10),
    TUD_HID_DESCRIPTOR(ITF_NUM_HID, 0, HID_ITF_PROTOCOL_NONE, 0, EPNUM_HID, CFG_TUD_HID_EP_BUFSIZE, 1),
    TUD_HID_DESCRIPTOR(ITF_NUM_CONFIG, 0, HID_ITF_PROTOCOL_NONE, 0, EPNUM_CONFIG, CFG_TUD_HID_EP_BUFSIZE, 1),
};

// Mode 6: Nuance PowerMic II + Strict Keyboard/Mouse + Web Config (3 interfaces)
// Also used during temporary Web Config recovery override (with fresh CAFE:BAF2 VID/PID).
const uint8_t configuration_descriptor6[] = {
    TUD_CONFIG_DESCRIPTOR(1, ITF_NUM_TOTAL, 0, TUD_CONFIG_DESC_LEN + 3 * TUD_HID_DESC_LEN, 0, 100),
    TUD_HID_DESCRIPTOR(ITF_NUM_PEDAL, 0, HID_ITF_PROTOCOL_NONE, 0, EPNUM_PEDAL, 4, 10),
    TUD_HID_DESCRIPTOR(ITF_NUM_HID, 0, HID_ITF_PROTOCOL_KEYBOARD, 0, EPNUM_HID, CFG_TUD_HID_EP_BUFSIZE, 1),
    TUD_HID_DESCRIPTOR(ITF_NUM_CONFIG, 0, HID_ITF_PROTOCOL_NONE, 0, EPNUM_CONFIG, CFG_TUD_HID_EP_BUFSIZE, 1),
};

// Mode 7: Strict Nuance PowerMic II — Keyboard + PowerMic + USB CDC Serial Config
// Interfaces 0-1: Pure Keyboard (hid_id 0) + PowerMic II HID (hid_id 1) — zero extra HID interfaces
// Interfaces 2-3: USB CDC (Serial) IAD for always-on Web Serial configuration without BOOTSEL
#define MODE7_CONFIG_TOTAL_LEN (TUD_CONFIG_DESC_LEN + 2 * TUD_HID_DESC_LEN + TUD_CDC_DESC_LEN)
const uint8_t configuration_descriptor7[] = {
    TUD_CONFIG_DESCRIPTOR(1, 4, 0, MODE7_CONFIG_TOTAL_LEN, 0, 100),
    TUD_HID_DESCRIPTOR(0, 0, HID_ITF_PROTOCOL_KEYBOARD, 0, EPNUM_HID, CFG_TUD_HID_EP_BUFSIZE, 1),
    TUD_HID_DESCRIPTOR(1, 0, HID_ITF_PROTOCOL_NONE, 0, EPNUM_PEDAL, 4, 10),
    TUD_CDC_DESCRIPTOR(2, 0, EPNUM_CDC_NOTIF, 8, EPNUM_CDC_OUT, EPNUM_CDC_IN, 64),
};
static_assert(sizeof(configuration_descriptor7) == MODE7_CONFIG_TOTAL_LEN, "configuration_descriptor7 length mismatch");

// Mode 8: Full Composite Nuance PowerMic II + USB CDC Serial Config (PowerScribe One recommended)
// Interfaces 0-2 (grouped by Audio IAD): UAC1 Audio Control + Speaker OUT + Microphone IN (16kHz 16-bit mono PCM stub)
// Interface 3 (MI_03): Exact 64-byte PowerMic II HID (TinyUSB hid_id 0)
// Interface 4 (MI_04): Strict Keyboard + Mouse HID (TinyUSB hid_id 1)
// Interfaces 5-6 (grouped by CDC IAD): USB CDC (Serial) for always-on Web Serial configuration
#define MODE8_CONFIG_TOTAL_LEN (242 + 8 + TUD_CDC_DESC_LEN)
const uint8_t configuration_descriptor8[] = {
    // Configuration Descriptor (9 bytes)
    TUD_CONFIG_DESCRIPTOR(1, 7, 0, MODE8_CONFIG_TOTAL_LEN, 0, 100),

    // Interface Association Descriptor for UAC1 Audio Function (Interfaces 0-2, 8 bytes)
    8, TUSB_DESC_INTERFACE_ASSOCIATION, 0, 3, TUSB_CLASS_AUDIO, 0x00, 0x00, 0,

    // Interface 0: UAC1 Audio Control (79 bytes: 9 std + 70 class-specific)
    9, TUSB_DESC_INTERFACE, 0, 0, 0, TUSB_CLASS_AUDIO, 0x01, 0x00, 0,
    10, 0x24, 0x01, 0x00, 0x01, U16_TO_U8S_LE(70), 2, 1, 2,
    12, 0x24, 0x02, 1, 0x01, 0x01, 0, 1, 0x00, 0x00, 0, 0,
    9,  0x24, 0x06, 5, 1, 1, 0x03, 0x00, 0,
    9,  0x24, 0x03, 2, 0x01, 0x03, 0, 5, 0,
    12, 0x24, 0x02, 3, 0x01, 0x02, 0, 1, 0x00, 0x00, 0, 0,
    9,  0x24, 0x06, 6, 3, 1, 0x03, 0x00, 0,
    9,  0x24, 0x03, 4, 0x01, 0x01, 0, 6, 0,

    // Interface 1: UAC1 Audio Streaming — Speaker OUT (52 bytes)
    9,  TUSB_DESC_INTERFACE, 1, 0, 0, TUSB_CLASS_AUDIO, 0x02, 0x00, 0,
    9,  TUSB_DESC_INTERFACE, 1, 1, 1, TUSB_CLASS_AUDIO, 0x02, 0x00, 0,
    7,  0x24, 0x01, 1, 1, 0x01, 0x00,
    11, 0x24, 0x02, 0x01, 1, 2, 16, 1, 0x80, 0x3E, 0x00,
    9,  TUSB_DESC_ENDPOINT, EPNUM_AUDIO_OUT, 0x09, U16_TO_U8S_LE(32), 1, 0, 0,
    7,  0x25, 0x01, 0x00, 0x00, 0x00, 0x00,

    // Interface 2: UAC1 Audio Streaming — Microphone IN (52 bytes)
    9,  TUSB_DESC_INTERFACE, 2, 0, 0, TUSB_CLASS_AUDIO, 0x02, 0x00, 0,
    9,  TUSB_DESC_INTERFACE, 2, 1, 1, TUSB_CLASS_AUDIO, 0x02, 0x00, 0,
    7,  0x24, 0x01, 4, 1, 0x01, 0x00,
    11, 0x24, 0x02, 0x01, 1, 2, 16, 1, 0x80, 0x3E, 0x00,
    9,  TUSB_DESC_ENDPOINT, EPNUM_AUDIO_IN, 0x05, U16_TO_U8S_LE(32), 1, 0, 0,
    7,  0x25, 0x01, 0x00, 0x00, 0x00, 0x00,

    // Interface 3 (MI_03): PowerMic II HID (25 bytes -> TinyUSB hid_id 0)
    TUD_HID_DESCRIPTOR(3, 0, HID_ITF_PROTOCOL_NONE, 0, EPNUM_PEDAL, 4, 10),

    // Interface 4 (MI_04): Strict Keyboard + Mouse HID (25 bytes -> TinyUSB hid_id 1)
    TUD_HID_DESCRIPTOR(4, 0, HID_ITF_PROTOCOL_NONE, 0, EPNUM_HID, CFG_TUD_HID_EP_BUFSIZE, 1),

    // Interfaces 5-6 (MI_05): USB CDC Serial Config (66 bytes)
    TUD_CDC_DESCRIPTOR(5, 0, EPNUM_CDC_NOTIF, 8, EPNUM_CDC_OUT, EPNUM_CDC_IN, 64),
};
static_assert(sizeof(configuration_descriptor8) == MODE8_CONFIG_TOTAL_LEN, "configuration_descriptor8 length mismatch");

// Mode 9: Strict VEC USB Footpedal (05F3:00FF) + Strict Keyboard/Mouse + USB CDC Serial Config
// Interfaces 0-1: VEC Footpedal HID (0x0C:0x03) + Strict KB/Mouse HID (zero extra HID interfaces for PowerScribe One)
// Interfaces 2-3: USB CDC (Serial) IAD for always-on Web Serial configuration without BOOTSEL
#define MODE9_CONFIG_TOTAL_LEN (TUD_CONFIG_DESC_LEN + 2 * TUD_HID_DESC_LEN + TUD_CDC_DESC_LEN)
const uint8_t configuration_descriptor9[] = {
    TUD_CONFIG_DESCRIPTOR(1, 4, 0, MODE9_CONFIG_TOTAL_LEN, TUSB_DESC_CONFIG_ATT_REMOTE_WAKEUP, 100),
    TUD_HID_DESCRIPTOR(ITF_NUM_PEDAL, 0, HID_ITF_PROTOCOL_NONE, 0, EPNUM_PEDAL, 8, 10),
    TUD_HID_DESCRIPTOR(ITF_NUM_HID, 0, HID_ITF_PROTOCOL_NONE, 0, EPNUM_HID, CFG_TUD_HID_EP_BUFSIZE, 1),
    TUD_CDC_DESCRIPTOR(2, 0, EPNUM_CDC_NOTIF, 8, EPNUM_CDC_OUT, EPNUM_CDC_IN, 64),
};
static_assert(sizeof(configuration_descriptor9) == MODE9_CONFIG_TOTAL_LEN, "configuration_descriptor9 length mismatch");

static uint8_t active_config_desc[384] = { 0 };
static_assert(sizeof(configuration_descriptor7) <= sizeof(active_config_desc), "active_config_desc buffer too small");
static_assert(sizeof(configuration_descriptor8) <= sizeof(active_config_desc), "active_config_desc buffer too small");
static_assert(sizeof(configuration_descriptor9) <= sizeof(active_config_desc), "active_config_desc buffer too small");

const uint8_t* configuration_descriptors[] = {
    configuration_descriptor0,
    configuration_descriptor1,
    configuration_descriptor2,
    configuration_descriptor3,
    configuration_descriptor4,
    configuration_descriptor5,
    configuration_descriptor6,
    configuration_descriptor7,
    configuration_descriptor8,
    configuration_descriptor9,
};
static_assert(sizeof(configuration_descriptors) / sizeof(configuration_descriptors[0]) == NOUR_DESCRIPTORS, "configuration_descriptors count mismatch");

char const* string_desc_arr[] = {
    (const char[]){ 0x09, 0x04 },  // 0: is supported language is English (0x0409)
    "VEC",                         // 1: Manufacturer
    "VEC USB Footpedal",           // 2: Product
    "123456789012",                // 3: Serial Number
};

static uint16_t get_hid_report_descriptor_length(uint8_t itf) {
    uint8_t pm_itf = pedal_or_powermic_hid_itf(our_descriptor->idx, temp_config_override);
    uint8_t main_itf = main_hid_itf(our_descriptor->idx, temp_config_override);
    if (itf == pm_itf) {
        return (uint16_t) (is_powermic_descriptor(our_descriptor->idx) ? powermic_report_descriptor_length : pedal_report_descriptor_length);
    } else if (itf == main_itf) {
        if (temp_config_override && is_powermic_kb_only_descriptor(our_descriptor->idx)) {
            return (uint16_t) host_report_descriptor_kb_mouse_strict_length;
        }
        return (uint16_t) ((our_descriptor->host_descriptor != nullptr) ? our_descriptor->host_descriptor_length : our_descriptor->descriptor_length);
    } else if (itf == ITF_NUM_CONFIG) {
        return (uint16_t) config_report_descriptor_length;
    }
    return 0;
}

// Invoked when received GET DEVICE DESCRIPTOR
// Application return pointer to descriptor
uint8_t const* tud_descriptor_device_cb() {
    if (temp_config_override) {
        desc_device.bcdUSB = 0x0200;
        desc_device.bDeviceClass = 0x00;
        desc_device.bDeviceSubClass = 0x00;
        desc_device.bDeviceProtocol = 0x00;
        desc_device.idVendor = RECOVERY_USB_VID;
        desc_device.idProduct = RECOVERY_USB_PID;
        desc_device.bcdDevice = 0x0100;
        desc_device.iSerialNumber = 0x03;
    } else if (has_cdc_config_descriptor(our_descriptor->idx)) {
        // Composite device with CDC Interface Association Descriptor (IAD):
        // Modes 7 & 8 (PowerMic II 0554:1001) and Mode 9 (VEC Footpedal 05F3:00FF)
        desc_device.bcdUSB = 0x0200;
        desc_device.bDeviceClass = TUSB_CLASS_MISC;
        desc_device.bDeviceSubClass = MISC_SUBCLASS_COMMON;
        desc_device.bDeviceProtocol = MISC_PROTOCOL_IAD;
        desc_device.idVendor = (our_descriptor->vid != 0) ? our_descriptor->vid : USB_VID;
        desc_device.idProduct = (our_descriptor->pid != 0) ? our_descriptor->pid : USB_PID;
        desc_device.bcdDevice = our_descriptor->bcd_device;
        desc_device.iSerialNumber = is_powermic_descriptor(our_descriptor->idx) ? 0x00 : 0x03;
    } else if (is_powermic_descriptor(our_descriptor->idx)) {
        // Mode 6: PowerMic II + WebHID Config (no IAD)
        desc_device.bcdUSB = 0x0110;
        desc_device.bDeviceClass = 0x00;
        desc_device.bDeviceSubClass = 0x00;
        desc_device.bDeviceProtocol = 0x00;
        desc_device.idVendor = our_descriptor->vid;
        desc_device.idProduct = our_descriptor->pid;
        desc_device.bcdDevice = our_descriptor->bcd_device;
        desc_device.iSerialNumber = 0x00;
    } else {
        desc_device.bcdUSB = 0x0200;
        desc_device.bDeviceClass = 0x00;
        desc_device.bDeviceSubClass = 0x00;
        desc_device.bDeviceProtocol = 0x00;
        desc_device.idVendor = (our_descriptor->vid != 0) ? our_descriptor->vid : USB_VID;
        desc_device.idProduct = (our_descriptor->pid != 0) ? our_descriptor->pid : USB_PID;
        desc_device.bcdDevice = our_descriptor->bcd_device;
        desc_device.iSerialNumber = 0x03;
    }
    return (uint8_t const*) &desc_device;
}

// Invoked when received GET CONFIGURATION DESCRIPTOR
// Application return pointer to descriptor
// Descriptor contents must exist long enough for transfer to complete
uint8_t const* tud_descriptor_configuration_cb(uint8_t index) {
    (void) index;
    uint8_t const* src = configuration_descriptors[our_descriptor->idx];
    if (temp_config_override) {
        src = is_powermic_descriptor(our_descriptor->idx) ? configuration_descriptor6 : configuration_descriptor0;
    }
    uint16_t total_len = (uint16_t) src[2] | ((uint16_t) src[3] << 8);
    if (total_len > sizeof(active_config_desc)) {
        return src;
    }
    memcpy(active_config_desc, src, total_len);
    uint16_t pos = 0;
    uint8_t hid_itf = 0;
    while (pos + 2 <= total_len) {
        uint8_t dlen = active_config_desc[pos];
        uint8_t dtype = active_config_desc[pos + 1];
        if ((dlen == 0) || (pos + dlen > total_len)) {
            break;
        }
        if ((dtype == HID_DESC_TYPE_HID) && (dlen >= 9)) {
            uint16_t rlen = get_hid_report_descriptor_length(hid_itf++);
            active_config_desc[pos + 7] = (uint8_t) (rlen & 0xFF);
            active_config_desc[pos + 8] = (uint8_t) ((rlen >> 8) & 0xFF);
        }
        pos += dlen;
    }
    return active_config_desc;
}

// Invoked when received GET HID REPORT DESCRIPTOR
// Application return pointer to descriptor
// Descriptor contents must exist long enough for transfer to complete
uint8_t const* tud_hid_descriptor_report_cb(uint8_t itf) {
    uint8_t pm_itf = pedal_or_powermic_hid_itf(our_descriptor->idx, temp_config_override);
    uint8_t main_itf = main_hid_itf(our_descriptor->idx, temp_config_override);
    if (itf == pm_itf) {
        return is_powermic_descriptor(our_descriptor->idx) ? powermic_report_descriptor : pedal_report_descriptor;
    } else if (itf == main_itf) {
        if (temp_config_override && is_powermic_kb_only_descriptor(our_descriptor->idx)) {
            // Recovery override serves configuration_descriptor6 whose main interface expects host_report_descriptor_kb_mouse_strict
            return host_report_descriptor_kb_mouse_strict;
        }
        return (our_descriptor->host_descriptor != nullptr) ? our_descriptor->host_descriptor : our_descriptor->descriptor;
    } else if (itf == ITF_NUM_CONFIG) {
        return config_report_descriptor;
    }

    return NULL;
}

static uint16_t _desc_str[32];

const char id_chars[33] = "0123456789ABCDEFGHIJKLMNOPQRSTUV";

// Invoked when received GET STRING DESCRIPTOR request
// Application return pointer to descriptor, whose contents must exist long enough for transfer to complete
uint16_t const* tud_descriptor_string_cb(uint8_t index, uint16_t langid) {
    (void) langid;
    uint8_t chr_count;

    if (index == 0) {
        memcpy(&_desc_str[1], string_desc_arr[0], 2);
        chr_count = 1;
    } else {
        // Note: the 0xEE index string is a Microsoft OS 1.0 Descriptors.
        // https://docs.microsoft.com/en-us/windows-hardware/drivers/usbcon/microsoft-defined-usb-descriptors

        if (!(index < sizeof(string_desc_arr) / sizeof(string_desc_arr[0])))
            return NULL;

        const char* str = string_desc_arr[index];
        if (temp_config_override) {
            if (index == 1) {
                str = "HID Remapper";
            } else if (index == 2) {
                str = "HID Remapper Config";
            }
        } else if (is_powermic_descriptor(our_descriptor->idx)) {
            if (index == 1) {
                str = "Dictaphone Corporation";
            } else if (index == 2) {
                str = "PowerMicII-NS";
            }
        }

        // Cap at max char
        chr_count = strlen(str);
        if (chr_count > 31)
            chr_count = 31;

        // Convert ASCII string into UTF-16
        for (uint8_t i = 0; i < chr_count; i++) {
            _desc_str[1 + i] = str[i];
        }

        if (index == 3) {
            uint64_t unique_id = get_unique_id();
            for (uint8_t i = 0; i < 12; i++) {
                _desc_str[1 + i] = id_chars[(unique_id >> (55 - i * 5)) & 0x1F];
            }
        }
    }

    // first byte is length (including header), second byte is string type
    _desc_str[0] = (TUSB_DESC_STRING << 8) | (2 * chr_count + 2);

    return _desc_str;
}

uint16_t tud_hid_get_report_cb(uint8_t itf, uint8_t report_id, hid_report_type_t report_type, uint8_t* buffer, uint16_t reqlen) {
    uint8_t pm_itf = pedal_or_powermic_hid_itf(our_descriptor->idx, temp_config_override);
    uint8_t main_itf = main_hid_itf(our_descriptor->idx, temp_config_override);
    if (itf == pm_itf) {
        if (is_powermic_descriptor(our_descriptor->idx)) {
            if (report_type == HID_REPORT_TYPE_FEATURE) {
                uint16_t len = (reqlen < sizeof(powermic_feature_report)) ? reqlen : sizeof(powermic_feature_report);
                memcpy(buffer, powermic_feature_report, len);
                return len;
            } else if (report_type == HID_REPORT_TYPE_INPUT) {
                uint16_t len = (reqlen < sizeof(last_powermic_input_report)) ? reqlen : sizeof(last_powermic_input_report);
                memcpy(buffer, last_powermic_input_report, len);
                return len;
            } else if ((report_type == HID_REPORT_TYPE_OUTPUT) && (reqlen >= 1)) {
                buffer[0] = powermic_record_led_state ? 1 : 0;
                return 1;
            }
        } else if (report_type == HID_REPORT_TYPE_INPUT) {
            uint16_t len = (reqlen < sizeof(last_pedal_input_report)) ? reqlen : sizeof(last_pedal_input_report);
            memcpy(buffer, last_pedal_input_report, len);
            return len;
        }
        return 0;
    } else if (itf == main_itf) {
        return handle_get_report0(report_id, buffer, reqlen);
    } else {
        return handle_get_report1(report_id, buffer, reqlen);
    }
}

void tud_hid_set_report_cb(uint8_t itf, uint8_t report_id, hid_report_type_t report_type, uint8_t const* buffer, uint16_t bufsize) {
    uint8_t pm_itf = pedal_or_powermic_hid_itf(our_descriptor->idx, temp_config_override);
    uint8_t main_itf = main_hid_itf(our_descriptor->idx, temp_config_override);
    if (itf == pm_itf) {
        if (is_powermic_descriptor(our_descriptor->idx)) {
            if ((report_type == HID_REPORT_TYPE_OUTPUT) && (bufsize >= 1)) {
                bool led_on = (buffer[0] & 0x01) != 0;
                activity_led_set_override(led_on);
                powermic_record_led_state = led_on;
                powermic_record_led_changed = true;
            } else if ((report_type == HID_REPORT_TYPE_FEATURE) && (bufsize > 0)) {
                uint16_t len = (bufsize < sizeof(powermic_feature_report)) ? bufsize : sizeof(powermic_feature_report);
                memcpy(powermic_feature_report, buffer, len);
            }
        }
    } else if (itf == main_itf) {
        if ((report_id == 0) && (report_type == 0) && (bufsize > 0)) {
            report_id = buffer[0];
            buffer++;
        }
        handle_set_report0(report_id, buffer, bufsize);
    } else {
        handle_set_report1(report_id, buffer, bufsize);
    }
}

void tud_hid_set_protocol_cb(uint8_t instance, uint8_t protocol) {
    printf("tud_hid_set_protocol_cb %d %d\n", instance, protocol);
    if ((instance == main_hid_itf(our_descriptor->idx, temp_config_override)) &&
        has_boot_keyboard_protocol(our_descriptor->idx, temp_config_override)) {
        boot_protocol_keyboard = (protocol == HID_PROTOCOL_BOOT);
        boot_protocol_updated = true;
    }
}

void tud_mount_cb() {
    reset_resolution_multiplier();
    cdc_reset_state();
    memset(last_powermic_input_report, 0, sizeof(last_powermic_input_report));
    memset(last_pedal_input_report, 0, sizeof(last_pedal_input_report));
    powermic_report_pending = false;
    pedal_report_pending = false;
    if (powermic_record_led_state) {
        activity_led_set_override(false);
        powermic_record_led_state = false;
        powermic_record_led_changed = true;
    }
    if (boot_protocol_keyboard) {
        boot_protocol_keyboard = false;
        boot_protocol_updated = true;
    }
}

void tud_suspend_cb(bool remote_wakeup_en) {
    printf("tud_suspend_cb\n");
}

void tud_resume_cb() {
    printf("tud_resume_cb\n");
}
