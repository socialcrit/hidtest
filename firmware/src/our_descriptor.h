#ifndef _OUR_DESCRIPTOR_H_
#define _OUR_DESCRIPTOR_H_

#include <stdint.h>

#define CONFIG_SIZE 32
#define RESOLUTION_MULTIPLIER 120

#define REPORT_ID_LEDS 98
#define REPORT_ID_MULTIPLIER 99
#define REPORT_ID_CONFIG 100
#define REPORT_ID_MONITOR 101

#define REPORT_ID_MOUSE 1
#define REPORT_ID_KEYBOARD 2
#define REPORT_ID_CONSUMER 3
#define REPORT_ID_PEDAL 9
#define REPORT_ID_POWERMIC 10

#define MAX_INPUT_REPORT_ID 10

#define NOUR_DESCRIPTORS 10

inline bool is_powermic_descriptor(uint8_t idx) {
    return (idx == 6) || (idx == 7) || (idx == 8);
}

inline bool is_strict_powermic_descriptor(uint8_t idx) {
    return (idx == 7) || (idx == 8);
}

inline bool is_strict_pedal_descriptor(uint8_t idx) {
    return (idx == 9);
}

inline bool hides_web_config_descriptor(uint8_t idx) {
    return (idx == 7) || (idx == 8) || (idx == 9);
}

inline bool has_cdc_config_descriptor(uint8_t idx) {
    return (idx == 7) || (idx == 8) || (idx == 9);
}

inline bool supports_config_override(uint8_t idx) {
    return is_powermic_descriptor(idx) || is_strict_pedal_descriptor(idx);
}

inline bool omits_consumer_control_descriptor(uint8_t idx) {
    return (idx == 0) || (idx == 6) || (idx == 7) || (idx == 8) || (idx == 9);
}

inline bool is_powermic_kb_only_descriptor(uint8_t idx) {
    return (idx == 7);
}

inline bool is_powermic_audio_composite_descriptor(uint8_t idx) {
    return (idx == 8);
}

// TinyUSB HID instance index (ordinal among HID interfaces in the active configuration):
// Mode 7 (!override): Interface 0 = Strict Keyboard (hid_id 0), Interface 1 = PowerMic II (hid_id 1), Interfaces 2-3 = USB CDC Serial Config
// Mode 8 (!override): Interfaces 0-2 = UAC1 Audio, Interface 3 = PowerMic II (hid_id 0), Interface 4 = KB/Mouse (hid_id 1), Interfaces 5-6 = USB CDC Serial Config
// Mode 9 (!override): Interface 0 = VEC Footpedal (hid_id 0), Interface 1 = Strict KB/Mouse (hid_id 1), Interfaces 2-3 = USB CDC Serial Config
// Modes 0-6 & recovery override: Interface 0 = Pedal/PowerMic (hid_id 0), Interface 1 = Main HID (hid_id 1), Interface 2 = Web Config (hid_id 2)
inline uint8_t pedal_or_powermic_hid_itf(uint8_t idx, bool config_override) {
    return ((idx == 7) && !config_override) ? 1 : 0;
}

inline uint8_t main_hid_itf(uint8_t idx, bool config_override) {
    return ((idx == 7) && !config_override) ? 0 : 1;
}

inline bool has_boot_keyboard_protocol(uint8_t idx, bool config_override) {
    return config_override || (idx == 0) || (idx == 1) || (idx == 6) || (idx == 7);
}

typedef void (*device_connected_t)(uint16_t interface, uint16_t vid, uint16_t pid);
typedef void (*device_disconnected_t)(uint8_t dev_addr);
typedef void (*main_loop_task_t)();
typedef void (*handle_received_report_t)(const uint8_t* report, int len, uint16_t interface, uint8_t external_report_id);
typedef uint16_t (*handle_get_report_t)(uint8_t report_id, uint8_t* buffer, uint16_t reqlen);
typedef void (*handle_set_report_t)(uint8_t report_id, const uint8_t* buffer, uint16_t reqlen);
typedef bool (*set_report_synchronous_t)(uint8_t report_id);
typedef void (*handle_get_report_response_t)(uint16_t interface, uint8_t report_id, uint8_t* report, uint16_t len);
typedef void (*handle_set_report_complete_t)(uint16_t interface, uint8_t report_id);
typedef void (*clear_report_t)(uint8_t* report, uint8_t report_id, uint16_t len);
typedef int32_t (*default_value_t)(uint32_t usage);
typedef void (*sanitize_report_t)(uint8_t report_id, uint8_t* buffer, uint16_t len);
typedef bool (*should_cause_wakeup_t)(uint8_t report_id, const uint8_t* buffer, uint16_t len);

struct our_descriptor_def_t {
    uint8_t idx;
    const uint8_t* descriptor;
    uint32_t descriptor_length;
    uint16_t vid = 0;
    uint16_t pid = 0;
    uint16_t bcd_device = 0x0100;
    const uint8_t* host_descriptor = nullptr;
    uint32_t host_descriptor_length = 0;
    device_connected_t device_connected = nullptr;
    device_disconnected_t device_disconnected = nullptr;
    main_loop_task_t main_loop_task = nullptr;
    handle_received_report_t handle_received_report = nullptr;
    handle_get_report_t handle_get_report = nullptr;
    handle_set_report_t handle_set_report = nullptr;
    set_report_synchronous_t set_report_synchronous = nullptr;
    handle_get_report_response_t handle_get_report_response = nullptr;
    handle_set_report_complete_t handle_set_report_complete = nullptr;
    clear_report_t clear_report = nullptr;
    default_value_t default_value = nullptr;
    sanitize_report_t sanitize_report = nullptr;
    should_cause_wakeup_t should_cause_wakeup = nullptr;
};

extern const our_descriptor_def_t our_descriptors[];

extern const uint8_t pedal_report_descriptor[];
extern const uint32_t pedal_report_descriptor_length;

extern const uint8_t powermic_report_descriptor[];
extern const uint32_t powermic_report_descriptor_length;

extern const uint8_t host_report_descriptor_kb_strict[];
extern const uint32_t host_report_descriptor_kb_strict_length;

extern const uint8_t host_report_descriptor_kb_mouse_strict[];
extern const uint32_t host_report_descriptor_kb_mouse_strict_length;

extern const uint8_t config_report_descriptor[];
extern const uint32_t config_report_descriptor_length;

extern const uint8_t boot_kb_report_descriptor[];
extern const uint32_t boot_kb_report_descriptor_length;

#endif
