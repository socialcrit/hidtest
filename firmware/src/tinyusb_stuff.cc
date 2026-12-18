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

#include "activity_led.h"
#include "config.h"
#include "globals.h"
#include "our_descriptor.h"
#include "platform.h"
#include "remapper.h"

// VEC / PI Engineering VEC Infinity Footpedal identification
#define USB_VID 0x05F3
#define USB_PID 0x00FF

enum {
    ITF_NUM_PEDAL = 0,   // Interface 0: VEC Foot Pedal or PowerMic II (no Report ID)
    ITF_NUM_HID,         // Interface 1: Keyboard / Mouse
    ITF_NUM_CONFIG,      // Interface 2: Web Config (0xFF00) - omitted in Strict Mode 7
    ITF_NUM_TOTAL
};

#define EPNUM_PEDAL   0x81
#define EPNUM_HID     0x82
#define EPNUM_CONFIG  0x83

static uint8_t powermic_feature_report[39] = { 0 };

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

const uint8_t configuration_descriptor0[] = {
    TUD_CONFIG_DESCRIPTOR(1, ITF_NUM_TOTAL, 0, TUD_CONFIG_DESC_LEN + 3 * TUD_HID_DESC_LEN, TUSB_DESC_CONFIG_ATT_REMOTE_WAKEUP, 100),
    TUD_HID_DESCRIPTOR(ITF_NUM_PEDAL, 0, HID_ITF_PROTOCOL_NONE, pedal_report_descriptor_length, EPNUM_PEDAL, CFG_TUD_HID_EP_BUFSIZE, 1),
    TUD_HID_DESCRIPTOR(ITF_NUM_HID, 0, HID_ITF_PROTOCOL_KEYBOARD, our_descriptors[0].host_descriptor_length, EPNUM_HID, CFG_TUD_HID_EP_BUFSIZE, 1),
    TUD_HID_DESCRIPTOR(ITF_NUM_CONFIG, 0, HID_ITF_PROTOCOL_NONE, config_report_descriptor_length, EPNUM_CONFIG, CFG_TUD_HID_EP_BUFSIZE, 1),
};

const uint8_t configuration_descriptor1[] = {
    TUD_CONFIG_DESCRIPTOR(1, ITF_NUM_TOTAL, 0, TUD_CONFIG_DESC_LEN + 3 * TUD_HID_DESC_LEN, TUSB_DESC_CONFIG_ATT_REMOTE_WAKEUP, 100),
    TUD_HID_DESCRIPTOR(ITF_NUM_PEDAL, 0, HID_ITF_PROTOCOL_NONE, pedal_report_descriptor_length, EPNUM_PEDAL, CFG_TUD_HID_EP_BUFSIZE, 1),
    TUD_HID_DESCRIPTOR(ITF_NUM_HID, 0, HID_ITF_PROTOCOL_KEYBOARD, our_descriptors[1].host_descriptor_length, EPNUM_HID, CFG_TUD_HID_EP_BUFSIZE, 1),
    TUD_HID_DESCRIPTOR(ITF_NUM_CONFIG, 0, HID_ITF_PROTOCOL_NONE, config_report_descriptor_length, EPNUM_CONFIG, CFG_TUD_HID_EP_BUFSIZE, 1),
};

const uint8_t configuration_descriptor2[] = {
    TUD_CONFIG_DESCRIPTOR(1, ITF_NUM_TOTAL, 0, TUD_CONFIG_DESC_LEN + TUD_HID_DESC_LEN + TUD_HID_INOUT_DESC_LEN + TUD_HID_DESC_LEN, 0, 100),
    TUD_HID_DESCRIPTOR(ITF_NUM_PEDAL, 0, HID_ITF_PROTOCOL_NONE, pedal_report_descriptor_length, EPNUM_PEDAL, CFG_TUD_HID_EP_BUFSIZE, 1),
    TUD_HID_INOUT_DESCRIPTOR(ITF_NUM_HID, 0, HID_ITF_PROTOCOL_NONE, our_descriptors[2].descriptor_length, 0x02, EPNUM_HID, CFG_TUD_HID_EP_BUFSIZE, 1),
    TUD_HID_DESCRIPTOR(ITF_NUM_CONFIG, 0, HID_ITF_PROTOCOL_NONE, config_report_descriptor_length, EPNUM_CONFIG, CFG_TUD_HID_EP_BUFSIZE, 1),
};

const uint8_t configuration_descriptor3[] = {
    TUD_CONFIG_DESCRIPTOR(1, ITF_NUM_TOTAL, 0, TUD_CONFIG_DESC_LEN + 3 * TUD_HID_DESC_LEN, 0, 100),
    TUD_HID_DESCRIPTOR(ITF_NUM_PEDAL, 0, HID_ITF_PROTOCOL_NONE, pedal_report_descriptor_length, EPNUM_PEDAL, CFG_TUD_HID_EP_BUFSIZE, 1),
    TUD_HID_DESCRIPTOR(ITF_NUM_HID, 0, HID_ITF_PROTOCOL_NONE, our_descriptors[3].descriptor_length, EPNUM_HID, CFG_TUD_HID_EP_BUFSIZE, 1),
    TUD_HID_DESCRIPTOR(ITF_NUM_CONFIG, 0, HID_ITF_PROTOCOL_NONE, config_report_descriptor_length, EPNUM_CONFIG, CFG_TUD_HID_EP_BUFSIZE, 1),
};

const uint8_t configuration_descriptor4[] = {
    TUD_CONFIG_DESCRIPTOR(1, ITF_NUM_TOTAL, 0, TUD_CONFIG_DESC_LEN + TUD_HID_DESC_LEN + TUD_HID_INOUT_DESC_LEN + TUD_HID_DESC_LEN, 0, 100),
    TUD_HID_DESCRIPTOR(ITF_NUM_PEDAL, 0, HID_ITF_PROTOCOL_NONE, pedal_report_descriptor_length, EPNUM_PEDAL, CFG_TUD_HID_EP_BUFSIZE, 1),
    TUD_HID_INOUT_DESCRIPTOR(ITF_NUM_HID, 0, HID_ITF_PROTOCOL_NONE, our_descriptors[4].descriptor_length, 0x02, EPNUM_HID, CFG_TUD_HID_EP_BUFSIZE, 1),
    TUD_HID_DESCRIPTOR(ITF_NUM_CONFIG, 0, HID_ITF_PROTOCOL_NONE, config_report_descriptor_length, EPNUM_CONFIG, CFG_TUD_HID_EP_BUFSIZE, 1),
};

const uint8_t configuration_descriptor5[] = {
    TUD_CONFIG_DESCRIPTOR(1, ITF_NUM_TOTAL, 0, TUD_CONFIG_DESC_LEN + 3 * TUD_HID_DESC_LEN, 0, 100),
    TUD_HID_DESCRIPTOR(ITF_NUM_PEDAL, 0, HID_ITF_PROTOCOL_NONE, pedal_report_descriptor_length, EPNUM_PEDAL, CFG_TUD_HID_EP_BUFSIZE, 1),
    TUD_HID_DESCRIPTOR(ITF_NUM_HID, 0, HID_ITF_PROTOCOL_NONE, our_descriptors[5].descriptor_length, EPNUM_HID, CFG_TUD_HID_EP_BUFSIZE, 1),
    TUD_HID_DESCRIPTOR(ITF_NUM_CONFIG, 0, HID_ITF_PROTOCOL_NONE, config_report_descriptor_length, EPNUM_CONFIG, CFG_TUD_HID_EP_BUFSIZE, 1),
};

// Mode 6: Nuance PowerMic II + Strict Keyboard/Mouse + Web Config (3 interfaces)
const uint8_t configuration_descriptor6[] = {
    TUD_CONFIG_DESCRIPTOR(1, ITF_NUM_TOTAL, 0, TUD_CONFIG_DESC_LEN + 3 * TUD_HID_DESC_LEN, TUSB_DESC_CONFIG_ATT_REMOTE_WAKEUP, 100),
    TUD_HID_DESCRIPTOR(ITF_NUM_PEDAL, 0, HID_ITF_PROTOCOL_NONE, powermic_report_descriptor_length, EPNUM_PEDAL, 4, 10),
    TUD_HID_DESCRIPTOR(ITF_NUM_HID, 0, HID_ITF_PROTOCOL_KEYBOARD, our_descriptors[6].host_descriptor_length, EPNUM_HID, CFG_TUD_HID_EP_BUFSIZE, 1),
    TUD_HID_DESCRIPTOR(ITF_NUM_CONFIG, 0, HID_ITF_PROTOCOL_NONE, config_report_descriptor_length, EPNUM_CONFIG, CFG_TUD_HID_EP_BUFSIZE, 1),
};

// Mode 7: Strict Nuance PowerMic II + Strict Keyboard/Mouse ONLY (2 interfaces, NO Web Config)
const uint8_t configuration_descriptor7[] = {
    TUD_CONFIG_DESCRIPTOR(1, 2, 0, TUD_CONFIG_DESC_LEN + 2 * TUD_HID_DESC_LEN, TUSB_DESC_CONFIG_ATT_REMOTE_WAKEUP, 100),
    TUD_HID_DESCRIPTOR(ITF_NUM_PEDAL, 0, HID_ITF_PROTOCOL_NONE, powermic_report_descriptor_length, EPNUM_PEDAL, 4, 10),
    TUD_HID_DESCRIPTOR(ITF_NUM_HID, 0, HID_ITF_PROTOCOL_KEYBOARD, our_descriptors[7].host_descriptor_length, EPNUM_HID, CFG_TUD_HID_EP_BUFSIZE, 1),
};

const uint8_t* configuration_descriptors[] = {
    configuration_descriptor0,
    configuration_descriptor1,
    configuration_descriptor2,
    configuration_descriptor3,
    configuration_descriptor4,
    configuration_descriptor5,
    configuration_descriptor6,
    configuration_descriptor7,
};

char const* string_desc_arr[] = {
    (const char[]){ 0x09, 0x04 },  // 0: is supported language is English (0x0409)
    "VEC",                         // 1: Manufacturer
    "VEC USB Footpedal",           // 2: Product
    "123456789012",                // 3: Serial Number
};

// Invoked when received GET DEVICE DESCRIPTOR
// Application return pointer to descriptor
uint8_t const* tud_descriptor_device_cb() {
    desc_device.idVendor = (our_descriptor->vid != 0) ? our_descriptor->vid : USB_VID;
    desc_device.idProduct = (our_descriptor->pid != 0) ? our_descriptor->pid : USB_PID;
    desc_device.bcdDevice = our_descriptor->bcd_device;
    return (uint8_t const*) &desc_device;
}

// Invoked when received GET CONFIGURATION DESCRIPTOR
// Application return pointer to descriptor
// Descriptor contents must exist long enough for transfer to complete
uint8_t const* tud_descriptor_configuration_cb(uint8_t index) {
    if ((our_descriptor->idx == 7) && temp_config_override) {
        return configuration_descriptor6;
    }
    return configuration_descriptors[our_descriptor->idx];
}

// Invoked when received GET HID REPORT DESCRIPTOR
// Application return pointer to descriptor
// Descriptor contents must exist long enough for transfer to complete
uint8_t const* tud_hid_descriptor_report_cb(uint8_t itf) {
    if (itf == ITF_NUM_PEDAL) {
        return is_powermic_descriptor(our_descriptor->idx) ? powermic_report_descriptor : pedal_report_descriptor;
    } else if (itf == ITF_NUM_HID) {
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
        if (is_powermic_descriptor(our_descriptor->idx)) {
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
    if (itf == ITF_NUM_PEDAL) {
        if (is_powermic_descriptor(our_descriptor->idx) && (report_type == HID_REPORT_TYPE_FEATURE)) {
            uint16_t len = (reqlen < sizeof(powermic_feature_report)) ? reqlen : sizeof(powermic_feature_report);
            memcpy(buffer, powermic_feature_report, len);
            return len;
        }
        return 0;
    } else if (itf == ITF_NUM_HID) {
        return handle_get_report0(report_id, buffer, reqlen);
    } else {
        return handle_get_report1(report_id, buffer, reqlen);
    }
}

void tud_hid_set_report_cb(uint8_t itf, uint8_t report_id, hid_report_type_t report_type, uint8_t const* buffer, uint16_t bufsize) {
    if (itf == ITF_NUM_PEDAL) {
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
    } else if (itf == ITF_NUM_HID) {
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
    boot_protocol_keyboard = (protocol == HID_PROTOCOL_BOOT);
    boot_protocol_updated = true;
}

void tud_mount_cb() {
    reset_resolution_multiplier();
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
