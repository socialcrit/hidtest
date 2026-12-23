import crc32 from './crc.js';
import usages from './usages.js';
import examples from './examples.js';

const REPORT_ID_CONFIG = 100;
const REPORT_ID_MONITOR = 101;
const CDC_SYNC0 = 0xA5;
const CDC_SYNC1 = 0x5A;
const CDC_MSG_SET_FEATURE = 0x01;
const CDC_MSG_GET_FEATURE = 0x02;
const CDC_MSG_SET_ACK = 0x81;
const CDC_MSG_GET_RESP = 0x82;
const CDC_MSG_MONITOR = 0x83;
const CDC_MSG_GET_EMPTY = 0x84;
const CDC_MONITOR_PAYLOAD_LEN = 63;
const CDC_RESPONSE_TIMEOUT_MS = 5000;
const STICKY_FLAG = 1 << 0;
const TAP_FLAG = 1 << 1;
const HOLD_FLAG = 1 << 2;
const CONFIG_SIZE = 32;
const CONFIG_VERSION = 18;
const VENDOR_ID = 0xCAFE;
const PRODUCT_ID = 0xBAF2;
const DEFAULT_PARTIAL_SCROLL_TIMEOUT = 1000000;
const DEFAULT_TAP_HOLD_THRESHOLD = 200000;
const DEFAULT_GPIO_DEBOUNCE_TIME = 5;
const DEFAULT_SCALING = 1000;
const DEFAULT_MACRO_ENTRY_DURATION = 1;

const NLAYERS = 8;
const NMACROS = 32;
const NEXPRESSIONS = 8;
const MACRO_ITEMS_IN_PACKET = 6;
const IGNORE_AUTH_DEV_INPUTS_FLAG = 1 << 4;
const GPIO_OUTPUT_MODE_FLAG = 1 << 5;
const NORMALIZE_GAMEPAD_INPUTS_FLAG = 1 << 6;
const HUB_PORT_NONE = 255;

const QUIRK_FLAG_RELATIVE_MASK = 0b10000000;
const QUIRK_FLAG_SIGNED_MASK = 0b01000000;
const QUIRK_SIZE_MASK = 0b00111111;

const LAYERS_USAGE_PAGE = 0xFFF10000;
const EXPR_USAGE_PAGE = 0xFFF30000;
const MIDI_USAGE_PAGE = 0xFFF70000;
const BUTTON_USAGE_PAGE = 0x00090000;

const RESET_INTO_BOOTSEL = 1;
const SET_CONFIG = 2;
const GET_CONFIG = 3;
const CLEAR_MAPPING = 4;
const ADD_MAPPING = 5;
const GET_MAPPING = 6;
const PERSIST_CONFIG = 7;
const GET_OUR_USAGES = 8;
const GET_THEIR_USAGES = 9;
const SUSPEND = 10;
const RESUME = 11;
const PAIR_NEW_DEVICE = 12;
const CLEAR_BONDS = 13;
const FLASH_B_SIDE = 14;
const CLEAR_MACROS = 15;
const APPEND_TO_MACRO = 16;
const GET_MACRO = 17;
const INVALID_COMMAND = 18;
const CLEAR_EXPRESSIONS = 19;
const APPEND_TO_EXPRESSION = 20;
const GET_EXPRESSION = 21;
const SET_MONITOR_ENABLED = 22;
const CLEAR_QUIRKS = 23;
const ADD_QUIRK = 24;
const GET_QUIRK = 25;

const PERSIST_CONFIG_SUCCESS = 1;
const PERSIST_CONFIG_CONFIG_TOO_BIG = 2;

const ops = {
    "PUSH": 0,
    "PUSH_USAGE": 1,
    "INPUT_STATE": 2,
    "ADD": 3,
    "MUL": 4,
    "EQ": 5,
    "TIME": 6,
    "MOD": 7,
    "GT": 8,
    "NOT": 9,
    "INPUT_STATE_BINARY": 10,
    "ABS": 11,
    "DUP": 12,
    "SIN": 13,
    "COS": 14,
    "DEBUG": 15,
    "AUTO_REPEAT": 16,
    "RELU": 17,
    "CLAMP": 18,
    "SCALING": 19,
    "LAYER_STATE": 20,
    "STICKY_STATE": 21,
    "TAP_STATE": 22,
    "HOLD_STATE": 23,
    "BITWISE_OR": 24,
    "BITWISE_AND": 25,
    "BITWISE_NOT": 26,
    "PREV_INPUT_STATE": 27,
    "PREV_INPUT_STATE_BINARY": 28,
    "STORE": 29,
    "RECALL": 30,
    "SQRT": 31,
    "ATAN2": 32,
    "ROUND": 33,
    "PORT": 34,
    "DPAD": 35,
    "EOL": 36,
    "INPUT_STATE_FP32": 37,
    "PREV_INPUT_STATE_FP32": 38,
    "MIN": 39,
    "MAX": 40,
    "IFTE": 41,
    "DIV": 42,
    "SWAP": 43,
    "MONITOR": 44,
    "SIGN": 45,
    "SUB": 46,
    "PRINT_IF": 47,
    "TIME_SEC": 48,
    "LT": 49,
    "PLUGGED_IN": 50,
    "INPUT_STATE_SCALED": 51,
    "PREV_INPUT_STATE_SCALED": 52,
    "DEADZONE": 53,
    "DEADZONE2": 54,
};

const opcodes = Object.fromEntries(Object.entries(ops).map(([key, value]) => [value, key]));

const expr_re = /((?:\/\*.*?\*\/)?)((?:(?!\/\*).)*)/gs;

const UINT8 = Symbol('uint8');
const UINT16 = Symbol('uint16');
const UINT32 = Symbol('uint32');
const INT32 = Symbol('int32');

let device = null;
let source_modal = null;
let target_modal = null;
let overwrite_confirm_modal = null;
let backup_modal = null;
let device_config_loaded = false;
let last_device_descriptor_number = null;
let extra_usages = { 'source': [], 'target': [] };
let config = {
    'version': CONFIG_VERSION,
    'unmapped_passthrough_layers': [0, 1, 2, 3, 4, 5, 6, 7],
    'partial_scroll_timeout': DEFAULT_PARTIAL_SCROLL_TIMEOUT,
    'tap_hold_threshold': DEFAULT_TAP_HOLD_THRESHOLD,
    'gpio_debounce_time_ms': DEFAULT_GPIO_DEBOUNCE_TIME,
    'interval_override': 0,
    'our_descriptor_number': 0,
    'ignore_auth_dev_inputs': false,
    'macro_entry_duration': DEFAULT_MACRO_ENTRY_DURATION,
    'gpio_output_mode': 0,
    'input_labels': 0,
    'normalize_gamepad_inputs': true,
    mappings: [{
        'source_usage': '0x00000000',
        'target_usage': '0x00000000',
        'layers': [0],
        'sticky': false,
        'tap': false,
        'hold': false,
        'scaling': DEFAULT_SCALING,
        'source_port': 0,
        'target_port': 0,
    }],
    macros: [
        [], [], [], [], [], [], [], [], [], [], [], [], [], [], [], [],
        [], [], [], [], [], [], [], [], [], [], [], [], [], [], [], []
    ],
    expressions: [
        '', '', '', '', '', '', '', ''
    ],
    quirks: [],
};
let monitor_enabled = false;
let monitor_min_val = {};
let monitor_max_val = {};
let unique_id_counter = 0;
let save_to_device_checkmark_timeout_id = null;
let busy = false;
let serial_port = null;
let serial_reader = null;
let serial_writer = null;
let serial_read_loop_promise = null;
let serial_pending_ack = null;
let serial_pending_get = null;
const ignored_usages = new Set([
]);
let modal_return_mapping = null;
let modal_return_element = null;

const UI_PREFS_STORAGE_KEY = 'hid_remapper_ui_prefs_v1';
const CONFIG_BACKUPS_STORAGE_KEY = 'hid_remapper_config_backups_v1';
const MAX_CONFIG_BACKUPS = 10;
const MIN_VISIBLE_LAYERS = 4;
const ui_state = {
    visible_layers: MIN_VISIBLE_LAYERS,
    group_by_layer: false,
    collapsed_groups: new Set(),
    filter_layer: 'all',
    search_query: '',
    sort_key: 'custom',
    sort_dir: 'asc',
    dirty: false,
    dragged_mapping: null,
    last_moved_mapping: null,
    last_moved_focus_selector: null,
    auto_expand_timeout_id: null,
};

document.addEventListener("DOMContentLoaded", function () {
    load_ui_prefs();

    document.getElementById("open_device").addEventListener("click", open_device);
    document.getElementById("open_serial_device").addEventListener("click", open_serial_device);
    document.getElementById("load_from_device").addEventListener("click", load_from_device);
    document.getElementById("save_to_device").addEventListener("click", () => save_to_device());
    document.getElementById("add_mapping").addEventListener("click", add_mapping_onclick);
    document.getElementById("add_first_mapping_btn").addEventListener("click", add_mapping_onclick);
    document.getElementById("reset_filters_btn").addEventListener("click", reset_mapping_filters);
    document.getElementById("download_json").addEventListener("click", download_json);
    document.getElementById("upload_json").addEventListener("click", upload_json);
    document.getElementById("restore_backup_btn").addEventListener("click", open_backup_modal);
    document.getElementById("info_notice_close").addEventListener("click", clear_info_notice);
    document.getElementById("overwrite_confirm_load_btn").addEventListener("click", () => {
        if (overwrite_confirm_modal) overwrite_confirm_modal.hide();
        load_from_device();
    });
    document.getElementById("overwrite_confirm_force_btn").addEventListener("click", () => {
        if (overwrite_confirm_modal) overwrite_confirm_modal.hide();
        save_to_device({ force_overwrite: true });
    });
    document.getElementById("flash_firmware").addEventListener("click", flash_firmware);
    document.getElementById("flash_b_side").addEventListener("click", flash_b_side);
    document.getElementById("pair_new_device").addEventListener("click", pair_new_device);
    document.getElementById("clear_bonds").addEventListener("click", clear_bonds);
    document.getElementById("monitor_clear").addEventListener("click", monitor_clear);
    document.getElementById("file_input").addEventListener("change", file_uploaded);
    document.getElementById("add_quirk").addEventListener("click", add_empty_quirk);

    device_buttons_set_disabled_state(true);

    document.getElementById("partial_scroll_timeout_input").addEventListener("change", partial_scroll_timeout_onchange);
    document.getElementById("tap_hold_threshold_input").addEventListener("change", tap_hold_threshold_onchange);
    document.getElementById("gpio_debounce_time_input").addEventListener("change", gpio_debounce_time_onchange);
    document.getElementById("macro_entry_duration_input").addEventListener("change", macro_entry_duration_onchange);
    for (let i = 0; i < NLAYERS; i++) {
        document.getElementById("unmapped_passthrough_checkbox" + i).addEventListener("change", unmapped_passthrough_onchange);
    }
    document.getElementById("interval_override_dropdown").addEventListener("change", interval_override_onchange);
    document.getElementById("our_descriptor_number_dropdown").addEventListener("change", our_descriptor_number_onchange);
    document.getElementById("gpio_output_mode_dropdown").addEventListener("change", gpio_output_mode_onchange);
    document.getElementById("input_labels_dropdown").addEventListener("change", input_labels_onchange("input_labels_dropdown"));
    document.getElementById("input_labels_modal_dropdown").addEventListener("change", input_labels_onchange("input_labels_modal_dropdown"));
    document.getElementById("ignore_auth_dev_inputs_checkbox").addEventListener("change", ignore_auth_dev_inputs_onchange);
    document.getElementById("normalize_gamepad_inputs_checkbox").addEventListener("change", normalize_gamepad_inputs_onchange);

    document.getElementById("nav-monitor-tab").addEventListener("shown.bs.tab", monitor_tab_shown);
    document.getElementById("nav-monitor-tab").addEventListener("hide.bs.tab", monitor_tab_hide);

    // Organization toolbar bindings
    document.getElementById("visible_layers_select").addEventListener("change", (e) => {
        clear_auto_expand_notice();
        set_visible_layers(parseInt(e.target.value, 10), { persist: true });
    });
    document.getElementById("settings_visible_layers_select").addEventListener("change", (e) => {
        clear_auto_expand_notice();
        set_visible_layers(parseInt(e.target.value, 10), { persist: true });
    });
    document.getElementById("group_by_layer_toggle").addEventListener("click", toggle_group_by_layer);
    document.getElementById("expand_all_groups_btn").addEventListener("click", () => set_all_groups_collapsed(false));
    document.getElementById("collapse_all_groups_btn").addEventListener("click", () => set_all_groups_collapsed(true));

    const search_input = document.getElementById("mapping_search_input");
    const search_clear = document.getElementById("mapping_search_clear");
    search_input.addEventListener("input", () => {
        ui_state.search_query = search_input.value;
        search_clear.classList.toggle("d-none", ui_state.search_query.length === 0);
        set_mappings_ui_state();
    });
    search_clear.addEventListener("click", () => {
        search_input.value = "";
        ui_state.search_query = "";
        search_clear.classList.add("d-none");
        search_input.focus();
        set_mappings_ui_state();
    });

    document.querySelectorAll("#layer_filter_bar button[data-layer-filter]").forEach((btn) => {
        btn.addEventListener("click", () => {
            ui_state.filter_layer = btn.getAttribute("data-layer-filter");
            update_layer_filter_bar_ui();
            set_mappings_ui_state();
        });
    });

    document.getElementById("mapping_sort_select").addEventListener("change", (e) => {
        const key = e.target.value;
        if (key === 'custom') {
            ui_state.sort_key = 'custom';
            update_sort_controls_ui();
        } else {
            apply_sort(key, ui_state.sort_dir);
        }
    });
    document.getElementById("mapping_sort_dir_btn").addEventListener("click", () => {
        const next_dir = ui_state.sort_dir === 'asc' ? 'desc' : 'asc';
        if (ui_state.sort_key === 'custom') {
            ui_state.sort_dir = next_dir;
            config['mappings'].reverse();
            mark_dirty();
            update_sort_controls_ui();
            set_mappings_ui_state();
        } else {
            apply_sort(ui_state.sort_key, next_dir);
        }
    });

    document.getElementById("input-column-header").addEventListener("click", column_header_sort_onclick('input_name'));
    document.getElementById("output-column-header").addEventListener("click", column_header_sort_onclick('output_name'));
    document.getElementById("layer-column-header").addEventListener("click", column_header_sort_onclick('layer'));

    if ("hid" in navigator) {
        navigator.hid.addEventListener('disconnect', hid_on_disconnect);
    } else if (!("serial" in navigator)) {
        display_error("Your browser doesn't support WebHID or Web Serial. Try Chrome (desktop version) or Edge.");
    }
    if ("serial" in navigator) {
        navigator.serial.addEventListener('disconnect', serial_on_disconnect);
    }

    setup_examples();
    source_modal = new bootstrap.Modal(document.getElementById('source_usage_modal'), {});
    target_modal = new bootstrap.Modal(document.getElementById('target_usage_modal'), {});
    overwrite_confirm_modal = new bootstrap.Modal(document.getElementById('overwrite_confirm_modal'), {});
    backup_modal = new bootstrap.Modal(document.getElementById('backup_modal'), {});
    setup_macros();
    setup_expressions();
    apply_visible_layers_to_controls();
    update_group_toggle_ui();
    update_sort_controls_ui();
    set_ui_state();
});

function is_device_connected() {
    return (device != null) || (serial_port != null);
}

function reject_serial_waiters(err) {
    if (serial_pending_ack != null) {
        const pending = serial_pending_ack;
        serial_pending_ack = null;
        clearTimeout(pending.timer);
        pending.reject(err);
    }
    if (serial_pending_get != null) {
        const pending = serial_pending_get;
        serial_pending_get = null;
        clearTimeout(pending.timer);
        pending.reject(err);
    }
}

async function close_serial_port() {
    const port = serial_port;
    const reader = serial_reader;
    const writer = serial_writer;
    const loop_promise = serial_read_loop_promise;

    serial_port = null;
    serial_reader = null;
    serial_writer = null;
    serial_read_loop_promise = null;

    reject_serial_waiters(new Error('Serial device disconnected.'));

    if (reader != null) {
        try {
            await reader.cancel();
        } catch (_e) {
            // Ignore cancel errors on already-closed streams
        }
    }
    if (loop_promise != null) {
        try {
            await loop_promise;
        } catch (_e) {
            // Ignore loop errors during teardown
        }
    }
    if (writer != null) {
        try {
            writer.releaseLock();
        } catch (_e) {
            // Ignore lock release errors
        }
    }
    if (port != null) {
        try {
            await port.close();
        } catch (_e) {
            // Ignore close errors if port was unplugged
        }
    }
}

function start_serial_read_loop(port) {
    const reader = port.readable.getReader();
    serial_reader = reader;

    const WAIT_SYNC0 = 0;
    const WAIT_SYNC1 = 1;
    const WAIT_TYPE = 2;
    const WAIT_PAYLOAD = 3;

    let state = WAIT_SYNC0;
    let msg_type = 0;
    let expected_len = 0;
    let payload_buf = null;
    let payload_pos = 0;

    const handle_byte = (b) => {
        switch (state) {
            case WAIT_SYNC0:
                if (b === CDC_SYNC0) {
                    state = WAIT_SYNC1;
                }
                break;
            case WAIT_SYNC1:
                if (b === CDC_SYNC1) {
                    state = WAIT_TYPE;
                } else if (b !== CDC_SYNC0) {
                    state = WAIT_SYNC0;
                }
                break;
            case WAIT_TYPE:
                msg_type = b;
                if (b === CDC_MSG_SET_ACK || b === CDC_MSG_GET_EMPTY) {
                    expected_len = 1;
                    payload_buf = new Uint8Array(1);
                    payload_pos = 0;
                    state = WAIT_PAYLOAD;
                } else if (b === CDC_MSG_GET_RESP) {
                    expected_len = CONFIG_SIZE;
                    payload_buf = new Uint8Array(CONFIG_SIZE);
                    payload_pos = 0;
                    state = WAIT_PAYLOAD;
                } else if (b === CDC_MSG_MONITOR) {
                    expected_len = CDC_MONITOR_PAYLOAD_LEN;
                    payload_buf = new Uint8Array(CDC_MONITOR_PAYLOAD_LEN);
                    payload_pos = 0;
                    state = WAIT_PAYLOAD;
                } else if (b === CDC_SYNC0) {
                    state = WAIT_SYNC1;
                } else {
                    state = WAIT_SYNC0;
                }
                break;
            case WAIT_PAYLOAD:
                payload_buf[payload_pos++] = b;
                if (payload_pos >= expected_len) {
                    const completed_type = msg_type;
                    const completed_buf = payload_buf;
                    state = WAIT_SYNC0;
                    payload_buf = null;
                    payload_pos = 0;

                    if (completed_type === CDC_MSG_SET_ACK) {
                        if (serial_pending_ack != null) {
                            const pending = serial_pending_ack;
                            serial_pending_ack = null;
                            clearTimeout(pending.timer);
                            pending.resolve();
                        }
                    } else if (completed_type === CDC_MSG_GET_RESP) {
                        if (serial_pending_get != null) {
                            const pending = serial_pending_get;
                            serial_pending_get = null;
                            clearTimeout(pending.timer);
                            pending.resolve(new DataView(completed_buf.buffer));
                        }
                    } else if (completed_type === CDC_MSG_GET_EMPTY) {
                        if (serial_pending_get != null) {
                            const pending = serial_pending_get;
                            serial_pending_get = null;
                            clearTimeout(pending.timer);
                            pending.resolve(new DataView(new ArrayBuffer(0)));
                        }
                    } else if (completed_type === CDC_MSG_MONITOR) {
                        handle_monitor_report_data(new DataView(completed_buf.buffer));
                    }
                }
                break;
        }
    };

    serial_read_loop_promise = (async () => {
        try {
            while (serial_port === port) {
                const { value, done } = await reader.read();
                if (done) {
                    break;
                }
                if (value) {
                    for (let i = 0; i < value.length; i++) {
                        handle_byte(value[i]);
                    }
                }
            }
        } catch (_e) {
            // Stream closed or unplugged
        } finally {
            try {
                reader.releaseLock();
            } catch (_e) {
                // Ignore
            }
            if (serial_reader === reader) {
                serial_reader = null;
            }
            if (serial_port === port) {
                serial_port = null;
                if (serial_writer != null) {
                    try {
                        serial_writer.releaseLock();
                    } catch (_e) {
                        // Ignore
                    }
                    serial_writer = null;
                }
                reject_serial_waiters(new Error('Serial device disconnected.'));
                device_config_loaded = false;
                last_device_descriptor_number = null;
                device_buttons_set_disabled_state(!is_device_connected());
            }
        }
    })();
}

async function open_device() {
    if (busy) {
        return;
    }
    if (!("hid" in navigator)) {
        display_error("Your browser doesn't support WebHID. Try Chrome (desktop version) or Edge.");
        return;
    }
    busy = true;

    clear_error();
    clear_info_notice();
    let success = false;
    let did_select_device = false;

    try {
        const devices = await navigator.hid.requestDevice({
            filters: [{ usagePage: 0xFF00, usage: 0x0020 }]
        });
        const config_interface = devices?.find(d => d.collections.some(c => c.usagePage == 0xff00));
        if (config_interface !== undefined) {
            did_select_device = true;
            await close_serial_port();
            if (device != null && device !== config_interface) {
                device.removeEventListener('inputreport', input_report_received);
            }
            device = config_interface;
            device_config_loaded = false;
            last_device_descriptor_number = null;
            if (!device.opened) {
                await device.open().catch((err) => { display_error(err + "\nIf you're on Linux, you might need to give yourself permissions to the appropriate /dev/hidraw* device."); });
            }
            success = device.opened;
            success &&= await check_device_version();
            if (success) {
                device.removeEventListener('inputreport', input_report_received);
                device.addEventListener('inputreport', input_report_received);
                await set_monitor_enabled(monitor_enabled);
                await get_usages_from_device();
                setup_usages_modals();
                bluetooth_buttons_set_visibility(device.productName.includes("Bluetooth"));
                if (!ui_state.dirty) {
                    await load_from_device_internal({ auto: true });
                } else {
                    display_info_notice('Device connected. Your unsaved editor changes were kept — click "Load from device" to read the device\'s saved configuration, or "Save to device" to apply your changes.');
                }
            }
        }
    } catch (e) {
        display_error(e);
    }

    if (did_select_device && !success) {
        device = null;
        device_config_loaded = false;
        last_device_descriptor_number = null;
    }

    device_buttons_set_disabled_state(!is_device_connected());

    busy = false;
}

async function open_serial_device() {
    if (busy) {
        return;
    }
    if (!("serial" in navigator)) {
        display_error("Your browser doesn't support Web Serial. Try Chrome (desktop version) or Edge.");
        return;
    }
    busy = true;

    clear_error();
    clear_info_notice();
    let success = false;
    let did_select_port = false;

    try {
        const port = await navigator.serial.requestPort({
            filters: [
                { usbVendorId: 0x05F3, usbProductId: 0x00FF },
                { usbVendorId: 0x0554, usbProductId: 0x1001 },
                { usbVendorId: 0xCAFE },
            ]
        });
        did_select_port = true;

        await close_serial_port();
        if (device != null) {
            device.removeEventListener('inputreport', input_report_received);
            device = null;
        }

        await port.open({ baudRate: 115200 });
        await port.setSignals({ dataTerminalReady: true, requestToSend: true });

        serial_port = port;
        serial_writer = port.writable.getWriter();
        start_serial_read_loop(port);

        device_config_loaded = false;
        last_device_descriptor_number = null;

        success = await check_device_version();
        if (success) {
            await set_monitor_enabled(monitor_enabled);
            await get_usages_from_device();
            setup_usages_modals();
            bluetooth_buttons_set_visibility(false);
            if (!ui_state.dirty) {
                await load_from_device_internal({ auto: true, via_serial: true });
            } else {
                display_info_notice('Device connected via Web Serial. Your unsaved editor changes were kept — click "Load from device" to read the device\'s saved configuration, or "Save to device" to apply your changes.');
            }
        }
    } catch (e) {
        if (e && e.name === 'NotFoundError') {
            // User cancelled the serial port picker
        } else {
            display_error(e);
        }
    }

    if (did_select_port && !success) {
        await close_serial_port();
        device_config_loaded = false;
        last_device_descriptor_number = null;
    }

    device_buttons_set_disabled_state(!is_device_connected());

    busy = false;
}

async function load_from_device() {
    if (!is_device_connected()) {
        return;
    }

    if (busy) {
        return;
    }
    busy = true;

    clear_error();
    clear_info_notice();

    document.getElementById('load_from_device').disabled = true;

    try {
        await load_from_device_internal({ auto: false });
    } catch (e) {
        display_error(e);
    }

    if (is_device_connected()) {
        document.getElementById('load_from_device').disabled = false;
    }

    busy = false;
}

async function load_from_device_internal({ auto = false, via_serial = false } = {}) {
    await send_feature_command(GET_CONFIG);
        const [config_version, flags, unmapped_passthrough_layer_mask, partial_scroll_timeout, mapping_count, our_usage_count, their_usage_count, interval_override, tap_hold_threshold, gpio_debounce_time_ms, our_descriptor_number, macro_entry_duration, quirk_count] =
            await read_config_feature([UINT8, UINT8, UINT8, UINT32, UINT16, UINT32, UINT32, UINT8, UINT32, UINT8, UINT8, UINT8, UINT16]);
        check_received_version(config_version);

        config['version'] = config_version;
        config['unmapped_passthrough_layers'] = mask_to_layer_list(unmapped_passthrough_layer_mask);
        config['partial_scroll_timeout'] = partial_scroll_timeout;
        config['tap_hold_threshold'] = tap_hold_threshold;
        config['gpio_debounce_time_ms'] = gpio_debounce_time_ms;
        config['interval_override'] = interval_override;
        config['our_descriptor_number'] = our_descriptor_number;
        config['ignore_auth_dev_inputs'] = !!(flags & IGNORE_AUTH_DEV_INPUTS_FLAG);
        config['gpio_output_mode'] = (flags & GPIO_OUTPUT_MODE_FLAG) ? 1 : 0;
        config['normalize_gamepad_inputs'] = !!(flags & NORMALIZE_GAMEPAD_INPUTS_FLAG);
        config['macro_entry_duration'] = macro_entry_duration + 1;
        config['mappings'] = [];

        for (let i = 0; i < mapping_count; i++) {
            await send_feature_command(GET_MAPPING, [[UINT32, i]]);
            const [target_usage, source_usage, scaling, layer_mask, mapping_flags, hub_ports] =
                await read_config_feature([UINT32, UINT32, INT32, UINT8, UINT8, UINT8]);
            config['mappings'].push({
                'target_usage': '0x' + target_usage.toString(16).padStart(8, '0'),
                'source_usage': '0x' + source_usage.toString(16).padStart(8, '0'),
                'scaling': scaling,
                'layers': mask_to_layer_list(layer_mask),
                'sticky': (mapping_flags & STICKY_FLAG) != 0,
                'tap': (mapping_flags & TAP_FLAG) != 0,
                'hold': (mapping_flags & HOLD_FLAG) != 0,
                'source_port': hub_ports & 0x0F,
                'target_port': (hub_ports >> 4) & 0x0F,
            });
        }

        config['macros'] = [];

        for (let macro_i = 0; macro_i < NMACROS; macro_i++) {
            let macro = [];
            let i = 0;
            let keep_going = true;
            while (keep_going) {
                await send_feature_command(GET_MACRO, [[UINT32, macro_i], [UINT32, i]]);
                const fields = await read_config_feature([UINT8, UINT32, UINT32, UINT32, UINT32, UINT32, UINT32]);
                const nitems = fields[0];
                const usages_ = fields.slice(1);
                if (nitems < MACRO_ITEMS_IN_PACKET) {
                    keep_going = false;
                }
                if ((macro.length == 0) && (nitems > 0)) {
                    macro = [[]];
                }
                for (const usage of usages_.slice(0, nitems)) {
                    if (usage == 0) {
                        macro.push([]);
                    } else {
                        macro.at(-1).push('0x' + usage.toString(16).padStart(8, '0'));
                    }
                }
                i += MACRO_ITEMS_IN_PACKET;
            }

            config['macros'].push(macro);
        }

        config['expressions'] = [];

        for (let expr_i = 0; expr_i < NEXPRESSIONS; expr_i++) {
            let expression = [];
            let i = 0;
            while (true) {
                await send_feature_command(GET_EXPRESSION, [[UINT32, expr_i], [UINT32, i]]);
                const fields = await read_config_feature([UINT8, UINT8, UINT8, UINT8, UINT8, UINT8, UINT8, UINT8, UINT8, UINT8, UINT8, UINT8, UINT8, UINT8, UINT8, UINT8, UINT8, UINT8, UINT8, UINT8, UINT8, UINT8, UINT8, UINT8, UINT8, UINT8, UINT8, UINT8]);
                const nelems = fields[0];
                if (nelems == 0) {
                    break;
                }
                let elems = fields.slice(1);
                for (let j = 0; j < nelems; j++) {
                    const elem = elems[0];
                    elems = elems.slice(1);
                    if ([ops['PUSH'], ops['PUSH_USAGE']].includes(elem)) {
                        const val = elems[3] << 24 | elems[2] << 16 | elems[1] << 8 | elems[0];
                        elems = elems.slice(4);
                        if (elem == ops['PUSH']) {
                            expression.push(val.toString());
                        } else {
                            expression.push('0x' + (val >>> 0).toString(16).padStart(8, '0'));
                        }
                    } else {
                        expression.push(opcodes[elem].toLowerCase());
                    }
                }
                i += nelems;
            }

            config['expressions'].push(expression.join(' '));
        }

        config['quirks'] = [];

        for (let quirk_i = 0; quirk_i < quirk_count; quirk_i++) {
            await send_feature_command(GET_QUIRK, [[UINT32, quirk_i]]);
            const [vendor_id, product_id, interface_, report_id, usage, bitpos, size_flags] =
                await read_config_feature([UINT16, UINT16, UINT8, UINT8, UINT32, UINT16, UINT8]);
            config['quirks'].push({
                'vendor_id': '0x' + vendor_id.toString(16).padStart(4, '0'),
                'product_id': '0x' + product_id.toString(16).padStart(4, '0'),
                'interface': interface_,
                'report_id': report_id,
                'usage': '0x' + usage.toString(16).padStart(8, '0'),
                'bitpos': bitpos,
                'size': size_flags & QUIRK_SIZE_MASK,
                'relative': (size_flags & QUIRK_FLAG_RELATIVE_MASK) != 0,
                'signed': (size_flags & QUIRK_FLAG_SIGNED_MASK) != 0,
            });
        }

        device_config_loaded = true;
        last_device_descriptor_number = our_descriptor_number;
        save_config_backup(auto ? 'Auto-loaded from device' : 'Loaded from device', config);

        ui_state.sort_key = 'custom';
        update_sort_controls_ui();
        set_dirty(false);
        maybe_auto_expand_layers('device config');
        set_ui_state();
        validate_ui_expressions();

        if (auto) {
            const count = config['mappings'].length;
            const via = via_serial ? ' via Web Serial' : '';
            display_info_notice('Connected' + via + ' and automatically loaded configuration from device (' + count + (count === 1 ? ' mapping' : ' mappings') + ').');
        }
}

async function save_to_device(options = {}) {
    if (!is_device_connected()) {
        return;
    }

    if (busy) {
        return;
    }
    busy = true;

    clear_error();
    clear_info_notice();

    document.getElementById('save_to_device').disabled = true;
    if (save_to_device_checkmark_timeout_id != null) {
        clearTimeout(save_to_device_checkmark_timeout_id);
    }
    document.getElementById('save_to_device_checkmark').classList.add('d-none');

    try {
        let device_descriptor_before_save = last_device_descriptor_number;
        if (!options.force_overwrite) {
            await send_feature_command(GET_CONFIG);
            const [dev_version, _dev_flags, _dev_unmapped, _dev_scroll, dev_mapping_count, _dev_our, _dev_their, _dev_interval, _dev_tap, _dev_gpio, dev_descriptor_number] =
                await read_config_feature([UINT8, UINT8, UINT8, UINT32, UINT16, UINT32, UINT32, UINT8, UINT32, UINT8, UINT8, UINT8, UINT16]);
            check_received_version(dev_version);
            device_descriptor_before_save = dev_descriptor_number;

            const local_active_mappings = count_active_mappings(config);
            const looks_like_accidental_wipe =
                (dev_mapping_count > 0) &&
                ((local_active_mappings === 0) || (!device_config_loaded && local_active_mappings < dev_mapping_count));

            if (looks_like_accidental_wipe) {
                const msg = 'Your HID Remapper currently has ' + dev_mapping_count +
                    (dev_mapping_count === 1 ? ' saved mapping' : ' saved mappings') +
                    ', but the editor currently has ' + local_active_mappings +
                    (local_active_mappings === 1 ? ' configured mapping' : ' configured mappings') +
                    (!device_config_loaded ? ' and has not loaded the device\'s configuration yet' : '') +
                    '. Saving now will permanently overwrite the configuration on the device.';
                document.getElementById('overwrite_confirm_message').innerText = msg;
                if (is_device_connected()) {
                    document.getElementById('save_to_device').disabled = false;
                }
                busy = false;
                if (overwrite_confirm_modal) {
                    overwrite_confirm_modal.show();
                }
                return;
            }
        }

        save_config_backup('Saved to device', config);

        await send_feature_command(SUSPEND);
        const flags = (config['ignore_auth_dev_inputs'] ? IGNORE_AUTH_DEV_INPUTS_FLAG : 0) |
            (config['gpio_output_mode'] ? GPIO_OUTPUT_MODE_FLAG : 0) |
            (config['normalize_gamepad_inputs'] ? NORMALIZE_GAMEPAD_INPUTS_FLAG : 0);
        await send_feature_command(SET_CONFIG, [
            [UINT8, flags],
            [UINT8, layer_list_to_mask(config['unmapped_passthrough_layers'])],
            [UINT32, config['partial_scroll_timeout']],
            [UINT8, config['interval_override']],
            [UINT32, config['tap_hold_threshold']],
            [UINT8, config['gpio_debounce_time_ms']],
            [UINT8, config['our_descriptor_number']],
            [UINT8, config['macro_entry_duration'] - 1],
        ]);
        await send_feature_command(CLEAR_MAPPING);

        for (const mapping of config['mappings']) {
            await send_feature_command(ADD_MAPPING, [
                [UINT32, parseInt(mapping['target_usage'], 16)],
                [UINT32, parseInt(mapping['source_usage'], 16)],
                [INT32, mapping['scaling']],
                [UINT8, layer_list_to_mask(mapping['layers'])],
                [UINT8, (mapping['sticky'] ? STICKY_FLAG : 0)
                    | (mapping['tap'] ? TAP_FLAG : 0)
                    | (mapping['hold'] ? HOLD_FLAG : 0)],
                [UINT8, ((mapping['target_port'] & 0x0F) << 4) | (mapping['source_port'] & 0x0F)],
            ]);
        }

        await send_feature_command(CLEAR_MACROS);
        let macro_i = 0;
        for (const macro of config['macros']) {
            if (macro_i >= NMACROS) {
                break;
            }

            const flat_zero_separated = macro.map((x) => x.concat(["0x00"])).flat().slice(0, -1);

            for (let i = 0; i < flat_zero_separated.length; i += MACRO_ITEMS_IN_PACKET) {
                const chunk_size = i + MACRO_ITEMS_IN_PACKET > flat_zero_separated.length
                    ? flat_zero_separated.length - i
                    : MACRO_ITEMS_IN_PACKET;
                await send_feature_command(APPEND_TO_MACRO,
                    [[UINT8, macro_i], [UINT8, chunk_size]].concat(
                        flat_zero_separated
                            .slice(i, i + chunk_size)
                            .map((x) => [UINT32, parseInt(x, 16)])));
            }

            macro_i++;
        }

        await send_feature_command(CLEAR_EXPRESSIONS);
        let expr_i = 0;
        for (const expr of config['expressions']) {
            if (expr_i >= NEXPRESSIONS) {
                break;
            }

            let elems = expr_to_elems(expr);
            while (elems.length > 0) {
                let bytes_left = 24;
                let items_to_send = [];
                let nelems = 0;
                while ((elems.length > 0) && (bytes_left > 0)) {
                    const elem = elems[0];
                    if ([ops["PUSH"], ops["PUSH_USAGE"]].includes(elem[0])) {
                        if (bytes_left >= 5) {
                            items_to_send.push([UINT8, elem[0]]);
                            items_to_send.push([UINT32, elem[1] >>> 0]);
                            bytes_left -= 5;
                            nelems++;
                            elems = elems.slice(1);
                        } else {
                            break
                        }
                    } else {
                        items_to_send.push([UINT8, elem[0]]);
                        bytes_left--;
                        nelems++;
                        elems = elems.slice(1);
                    }
                }
                await send_feature_command(APPEND_TO_EXPRESSION,
                    [[UINT8, expr_i], [UINT8, nelems]].concat(items_to_send));
            }

            expr_i++;
        }

        await send_feature_command(CLEAR_QUIRKS);
        for (const quirk of config['quirks']) {
            const size_flags = (quirk['size'] & QUIRK_SIZE_MASK) |
                (quirk['relative'] ? QUIRK_FLAG_RELATIVE_MASK : 0) |
                (quirk['signed'] ? QUIRK_FLAG_SIGNED_MASK : 0);
            await send_feature_command(ADD_QUIRK, [
                [UINT16, parseInt(quirk['vendor_id'], 16)],
                [UINT16, parseInt(quirk['product_id'], 16)],
                [UINT8, quirk['interface']],
                [UINT8, quirk['report_id']],
                [UINT32, parseInt(quirk['usage'], 16)],
                [UINT16, quirk['bitpos']],
                [UINT8, size_flags],
            ]);
        }

        await send_feature_command(PERSIST_CONFIG);

        let [persist_config_return_code] = await read_config_feature([UINT8]);

        await send_feature_command(RESUME);

        switch (persist_config_return_code) {
            case PERSIST_CONFIG_SUCCESS: {
                const descriptor_changed =
                    (device_descriptor_before_save !== null) &&
                    (device_descriptor_before_save !== config['our_descriptor_number']);
                device_config_loaded = true;
                last_device_descriptor_number = config['our_descriptor_number'];
                set_dirty(false);
                document.getElementById('save_to_device_checkmark').classList.remove('d-none');
                save_to_device_checkmark_timeout_id = setTimeout(() => {
                    document.getElementById('save_to_device_checkmark').classList.add('d-none');
                    save_to_device_checkmark_timeout_id = null;
                }, 3000);
                if (descriptor_changed) {
                    const newMode = config['our_descriptor_number'];
                    if (newMode === 9) {
                        display_info_notice('Configuration saved. Unplug and replug HID Remapper to apply Mode 9. After replugging, use "Open via Serial" for always-on configuration while keeping PowerScribe One compatibility (or tap BOOTSEL as a backup).');
                    } else if (newMode === 7 || newMode === 8) {
                        display_info_notice('Configuration saved. Unplug and replug HID Remapper to apply the new strict mode. To re-enter Web Config later, tap the RP2040 BOOTSEL button while plugged in (or press LCtrl+RCtrl+LShift+Esc / LCtrl+LAlt+LShift+Esc).');
                    } else {
                        display_info_notice('Configuration saved. Unplug and replug HID Remapper for the new Emulated Device Type to take effect.');
                    }
                }
                break;
            }
            case PERSIST_CONFIG_CONFIG_TOO_BIG:
                display_error('Configuration too big to persist.');
                break;
            default:
                throw new Error('Unknown PERSIST_CONFIG return code (' + persist_config_return_code + ').');
        }
    } catch (e) {
        display_error(e);
    }

    if (is_device_connected()) {
        document.getElementById('save_to_device').disabled = false;
    }

    busy = false;
}

async function do_get_usages_from_device(command, rle_count) {
    const extra_usage_set = new Set();
    let i = 0;
    while (i < rle_count) {
        await send_feature_command(command, [[UINT32, i]]);
        const fields = await read_config_feature([UINT32, UINT32, UINT32, UINT32, UINT32, UINT32]);

        for (let j = 0; j < 3; j++) {
            const usage = fields[2 * j];
            const count = fields[2 * j + 1];
            if (usage != 0) {
                for (let k = 0; k < count; k++) {
                    const u = '0x' + (usage + k).toString(16).padStart(8, '0');
                    if (!ignored_usages.has(u)) {
                        extra_usage_set.add(u);
                    }
                }
            }
        }

        i += 3;
    }

    const extra_usages_ = Array.from(extra_usage_set);
    extra_usages_.sort();
    return extra_usages_;
}

async function get_usages_from_device() {
    await send_feature_command(GET_CONFIG);
    const [config_version, flags, unmapped_passthrough_layer_mask, partial_scroll_timeout, mapping_count, our_usage_count, their_usage_count, interval_override, tap_hold_threshold, gpio_debounce_time_ms, our_descriptor_number, macro_entry_duration, quirk_count] =
        await read_config_feature([UINT8, UINT8, UINT8, UINT32, UINT16, UINT32, UINT32, UINT8, UINT32, UINT8, UINT8, UINT8, UINT16]);
    check_received_version(config_version);

    extra_usages['target'] =
        await do_get_usages_from_device(GET_OUR_USAGES, our_usage_count);
    extra_usages['source'] =
        await do_get_usages_from_device(GET_THEIR_USAGES, their_usage_count);
}

function set_config_ui_state() {
    document.getElementById('partial_scroll_timeout_input').value = Math.round(config['partial_scroll_timeout'] / 1000);
    document.getElementById('tap_hold_threshold_input').value = Math.round(config['tap_hold_threshold'] / 1000);
    document.getElementById('gpio_debounce_time_input').value = config['gpio_debounce_time_ms'];
    for (let i = 0; i < NLAYERS; i++) {
        document.getElementById('unmapped_passthrough_checkbox' + i).checked =
            config['unmapped_passthrough_layers'].includes(i);
    }
    document.getElementById('interval_override_dropdown').value = config['interval_override'];
    document.getElementById('our_descriptor_number_dropdown').value = config['our_descriptor_number'];
    document.getElementById('ignore_auth_dev_inputs_checkbox').checked = config['ignore_auth_dev_inputs'];
    document.getElementById('macro_entry_duration_input').value = config['macro_entry_duration'];
    document.getElementById('gpio_output_mode_dropdown').value = config['gpio_output_mode'];
    document.getElementById('input_labels_dropdown').value = config['input_labels'];
    document.getElementById('input_labels_modal_dropdown').value = config['input_labels'];
    document.getElementById('normalize_gamepad_inputs_checkbox').checked = config['normalize_gamepad_inputs'];
}

function set_mappings_ui_state() {
    const container = document.getElementById('mappings');
    clear_children(container);

    const total_count = config['mappings'].length;
    const filtered_mappings = config['mappings'].filter(mapping_matches_filter);
    const visible_count = filtered_mappings.length;

    update_layer_filter_bar_ui();
    update_mappings_summary_ui(visible_count, total_count);

    const empty_state = document.getElementById('mappings_empty_state');
    const no_matches_state = document.getElementById('mappings_no_matches_state');
    empty_state.classList.toggle('d-none', total_count > 0);
    no_matches_state.classList.toggle('d-none', !(total_count > 0 && visible_count === 0));

    let focus_target = null;

    if (ui_state.group_by_layer && total_count > 0 && visible_count > 0) {
        const groups = build_layer_groups(filtered_mappings);
        for (const group of groups) {
            const is_collapsed = ui_state.collapsed_groups.has(group.key);
            const header_el = create_layer_group_header(group, is_collapsed);
            container.appendChild(header_el);

            if (!is_collapsed) {
                for (let idx = 0; idx < group.mappings.length; idx++) {
                    const row = add_mapping(group.mappings[idx], group.mappings, idx);
                    if (group.mappings[idx] === ui_state.last_moved_mapping && ui_state.last_moved_focus_selector) {
                        focus_target = row.querySelector(ui_state.last_moved_focus_selector);
                    }
                }
            }
        }
    } else if (visible_count > 0) {
        for (let idx = 0; idx < filtered_mappings.length; idx++) {
            const row = add_mapping(filtered_mappings[idx], filtered_mappings, idx);
            if (filtered_mappings[idx] === ui_state.last_moved_mapping && ui_state.last_moved_focus_selector) {
                focus_target = row.querySelector(ui_state.last_moved_focus_selector);
            }
        }
    }

    if (focus_target && !focus_target.disabled) {
        focus_target.focus({ preventScroll: true });
    }
    ui_state.last_moved_mapping = null;
    ui_state.last_moved_focus_selector = null;
}

function set_macros_ui_state() {
    let macro_i = 0;
    for (const macro of config['macros']) {
        if (macro_i >= NMACROS) {
            break;
        }

        const macro_element = document.getElementById('macro_' + macro_i);
        const macro_entries = macro_element.querySelector('.macro_entries');
        clear_children(macro_entries);
        for (const entry of macro) {
            const entry_element = add_macro_entry(macro_element);
            for (const item of entry) {
                const item_element = add_macro_item(entry_element);
                const usage_button_element = item_element.querySelector('.macro_item_usage');
                usage_button_element.querySelector('.button_label').innerText = readable_target_usage_name(item);
                usage_button_element.title = item;
                usage_button_element.setAttribute('data-hid-usage', item);
            }
            if (entry.length == 0) {
                add_macro_item(entry_element);
            }
        }

        macro_i++;
    }
    set_macro_previews();
}

function set_macro_previews() {
    for (let i = 0; i < NMACROS; i++) {
        const macro_element = document.getElementById('macro_' + i);
        const preview = Array.from(macro_element.querySelectorAll('.macro_entry'),
            (entry_element) => Array.from(entry_element.querySelectorAll('.macro_item_usage .button_label'),
                (item_element) => item_element.innerText == "Nothing" ? "∅" : item_element.innerText
            ).join('+')).join(', ');
        macro_element.querySelector('.macro_preview').innerText = preview;
    }
}

function set_expressions_ui_state() {
    const json_to_ui = function (op) {
        if (op.toLowerCase().startsWith('0x')) {
            return op;
        }
        if (/^[0-9-]/.test(op)) {
            return (parseInt(op, 10) / 1000).toString();
        }
        if (op.toLowerCase() == 'eol') {
            return '\n';
        }
        return op;
    }

    let expr_i = 0;
    for (const expr of config['expressions']) {
        if (expr_i >= NEXPRESSIONS) {
            break;
        }

        const expression_input = document.getElementById('expression_' + expr_i).querySelector('.expression_input');
        const expression_text = [...expr.matchAll(expr_re).map(x => x[1] + x[2].split(/\s+/).map(json_to_ui).join(' ').replace(/( )?\n /g, '\n'))].join('');
        expression_input.value = expression_text;

        const eols = expression_text.match(/\n/g);
        // This doesn't take wrapped lines into consideration.
        expression_input.rows = eols == null ? 1 : eols.length + 1;

        expr_i++;
    }
}

function set_ui_state() {
    if (config['version'] == 3) {
        config['unmapped_passthrough_layers'] = config['unmapped_passthrough'] ? [0] : [];
        delete config['unmapped_passthrough'];
        for (const mapping of config['mappings']) {
            mapping['layers'] = [mapping['layer']];
            delete mapping['layer'];
        }
        config['macros'] = [[], [], [], [], [], [], [], []];
    }
    if (config['version'] < 5) {
        for (const mapping of config['mappings']) {
            mapping['tap'] = false;
            mapping['hold'] = false;
        }
        config['tap_hold_threshold'] = DEFAULT_TAP_HOLD_THRESHOLD;
    }
    if (config['version'] < 6) {
        config['expressions'] = ['', '', '', '', '', '', '', ''];
    }
    if (config['version'] < 7) {
        while (config['macros'].length < NMACROS) {
            config['macros'].push([]);
        }
        config['gpio_debounce_time_ms'] = DEFAULT_GPIO_DEBOUNCE_TIME;
    }
    if (config['version'] < 9) {
        config['our_descriptor_number'] = 0;
        config['ignore_auth_dev_inputs'] = false;
    }
    if (config['version'] < 10) {
        config['macro_entry_duration'] = DEFAULT_MACRO_ENTRY_DURATION;
        config['gpio_output_mode'] = 0;
    }
    if (config['version'] < 11) {
        for (const mapping of config['mappings']) {
            mapping['source_port'] = 0;
            mapping['target_port'] = 0;
        }
    }
    if (config['version'] < 12) {
        config['quirks'] = [];
    }
    if (config['version'] < 16) {
        config['input_labels'] = 0;
    }
    if (config['version'] < 18) {
        // Normalize gamepad inputs defaults to true, but if we're loading a <18 config,
        // set it to false to preserve previous behavior.
        config['normalize_gamepad_inputs'] = false;
    }
    if (config['version'] < CONFIG_VERSION) {
        config['version'] = CONFIG_VERSION;
    }

    set_config_ui_state();
    set_mappings_ui_state();
    set_macros_ui_state();
    set_expressions_ui_state();
    set_quirks_ui_state();
    setup_usages_modals();
}

function set_port_badge(button_element, port) {
    const port_badge = button_element.querySelector('.hub_port_badge');
    port_badge.innerText = port;
    if (port == 0) {
        port_badge.classList.add('d-none');
    } else {
        port_badge.classList.remove('d-none');
    }
}

function add_mapping(mapping, scope_list = null, scope_index = 0) {
    const template = document.getElementById("mapping_template");
    const container = document.getElementById("mappings");
    const clone = template.content.cloneNode(true).firstElementChild;
    const effective_scope = scope_list || config['mappings'];
    const effective_idx = scope_list ? scope_index : effective_scope.indexOf(mapping);

    // Quick-move & delete controls
    const move_top_btn = clone.querySelector(".move_top_btn");
    const move_up_btn = clone.querySelector(".move_up_btn");
    const move_down_btn = clone.querySelector(".move_down_btn");
    const move_bottom_btn = clone.querySelector(".move_bottom_btn");
    const at_first = effective_idx <= 0;
    const at_last = effective_idx >= effective_scope.length - 1;
    move_top_btn.disabled = at_first;
    move_up_btn.disabled = at_first;
    move_down_btn.disabled = at_last;
    move_bottom_btn.disabled = at_last;

    move_top_btn.addEventListener("click", () => move_mapping_in_scope(mapping, effective_scope, 'top', '.move_top_btn'));
    move_up_btn.addEventListener("click", () => move_mapping_in_scope(mapping, effective_scope, 'up', '.move_up_btn'));
    move_down_btn.addEventListener("click", () => move_mapping_in_scope(mapping, effective_scope, 'down', '.move_down_btn'));
    move_bottom_btn.addEventListener("click", () => move_mapping_in_scope(mapping, effective_scope, 'bottom', '.move_bottom_btn'));
    clone.querySelector(".delete_button").addEventListener("click", delete_mapping(mapping));

    // Drag-and-drop initiated cleanly from drag handle
    const drag_handle = clone.querySelector(".drag-handle");
    drag_handle.addEventListener("pointerdown", () => {
        clone.setAttribute("draggable", "true");
    });
    drag_handle.addEventListener("pointerup", () => {
        clone.setAttribute("draggable", "false");
    });
    clone.addEventListener("dragstart", (e) => {
        if (clone.getAttribute("draggable") !== "true") {
            e.preventDefault();
            return;
        }
        ui_state.dragged_mapping = mapping;
        clone.classList.add("is-dragging");
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", String(config['mappings'].indexOf(mapping)));
    });
    clone.addEventListener("dragover", (e) => {
        if (!ui_state.dragged_mapping || ui_state.dragged_mapping === mapping) {
            return;
        }
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        const rect = clone.getBoundingClientRect();
        const drop_before = e.clientY < rect.top + rect.height / 2;
        clone.classList.toggle("drop-before", drop_before);
        clone.classList.toggle("drop-after", !drop_before);
    });
    clone.addEventListener("dragleave", (e) => {
        if (!clone.contains(e.relatedTarget)) {
            clone.classList.remove("drop-before", "drop-after");
        }
    });
    clone.addEventListener("drop", (e) => {
        e.preventDefault();
        const drop_before = clone.classList.contains("drop-before");
        clear_all_drag_classes();
        if (!ui_state.dragged_mapping || ui_state.dragged_mapping === mapping) {
            return;
        }
        const dragged = ui_state.dragged_mapping;
        ui_state.dragged_mapping = null;

        if (ui_state.group_by_layer) {
            const target_group = get_primary_layer_key(mapping);
            if (get_primary_layer_key(dragged) !== target_group) {
                reassign_mapping_primary_layer(dragged, target_group);
            }
        }
        reorder_mapping_relative_to(dragged, mapping, drop_before);
    });
    clone.addEventListener("dragend", () => {
        clone.setAttribute("draggable", "false");
        ui_state.dragged_mapping = null;
        clear_all_drag_classes();
    });

    const sticky_checkbox = clone.querySelector(".sticky_checkbox");
    sticky_checkbox.checked = mapping['sticky'];
    sticky_checkbox.addEventListener("change", sticky_onclick(mapping, sticky_checkbox));
    const tap_checkbox = clone.querySelector(".tap_checkbox");
    tap_checkbox.checked = mapping['tap'];
    tap_checkbox.addEventListener("change", tap_onclick(mapping, tap_checkbox));
    const hold_checkbox = clone.querySelector(".hold_checkbox");
    hold_checkbox.checked = mapping['hold'];
    hold_checkbox.addEventListener("change", hold_onclick(mapping, hold_checkbox));
    const scaling_input = clone.querySelector(".scaling_input");
    scaling_input.value = mapping['scaling'] / 1000;
    scaling_input.addEventListener("input", scaling_onchange(mapping, scaling_input));
    for (let i = 0; i < NLAYERS; i++) {
        const layer_checkbox = clone.querySelector(".layer_checkbox" + i);
        layer_checkbox.checked = mapping['layers'].includes(i);
        layer_checkbox.addEventListener("change", layer_checkbox_onchange(mapping, layer_checkbox, i));
        const layer_cell = layer_checkbox.closest(".layer-cell");
        if (layer_cell) {
            layer_cell.classList.toggle("d-none", i >= ui_state.visible_layers);
        }
    }
    const source_button = clone.querySelector(".source_button");
    source_button.querySelector('.button_label').innerText =
        'source_name' in mapping ? mapping['source_name'] : readable_usage_name(mapping['source_usage']);
    source_button.setAttribute('data-hid-usage', mapping['source_usage']);
    source_button.title = mapping['source_usage'];
    source_button.addEventListener("click", show_usage_modal(mapping, 'source', clone));
    set_port_badge(source_button, mapping['source_port']);
    const target_button = clone.querySelector(".target_button");
    target_button.querySelector('.button_label').innerText = readable_target_usage_name(mapping['target_usage']);
    target_button.setAttribute('data-hid-usage', mapping['target_usage']);
    target_button.title = mapping['target_usage'];
    target_button.addEventListener("click", show_usage_modal(mapping, 'target', clone));
    set_port_badge(target_button, mapping['target_port']);

    if (mapping === ui_state.last_moved_mapping) {
        clone.classList.add("row-moved-flash");
        setTimeout(() => clone.classList.remove("row-moved-flash"), 220);
    }

    container.appendChild(clone);
    set_forced_layers(mapping, clone);
    set_forced_flags(mapping, clone);
    if (modal_return_mapping === mapping) {
        modal_return_element = clone;
    }
    return clone;
}

function download_json() {
    clear_error();
    let element = document.createElement('a');
    element.setAttribute('href', 'data:application/json,' + encodeURIComponent(JSON.stringify(config, null, 4)));
    element.setAttribute('download', 'hid-remapper-config.json');

    element.style.display = 'none';
    document.body.appendChild(element);

    element.click();

    document.body.removeChild(element);
}

function upload_json() {
    clear_error();
    document.getElementById("file_input").click();
}

async function flash_firmware() {
    display_error("HID Remapper should now be in firmware flashing mode. Copy UF2 file to the drive that appeared. If you don't want to flash new firmware at this time, just unplug and replug the device.");
    await send_feature_command(RESET_INTO_BOOTSEL);
}

async function flash_b_side() {
    display_error("Side B should now be flashed with firmware version matching side A. Disconnect and reconnect the device.");
    await send_feature_command(FLASH_B_SIDE);
}

async function pair_new_device() {
    await send_feature_command(PAIR_NEW_DEVICE);
}

async function clear_bonds() {
    await send_feature_command(CLEAR_BONDS);
}

function file_uploaded() {
    const reader = new FileReader();
    reader.onload = function (e) {
        try {
            const new_config = JSON.parse(e.target.result);
            check_json_version(new_config['version']);
            config = new_config;
            save_config_backup('Imported JSON', config);
            ui_state.sort_key = 'custom';
            update_sort_controls_ui();
            set_dirty(true);
            maybe_auto_expand_layers('imported JSON');
            set_ui_state();
            validate_ui_expressions();
            switch_to_mappings_tab();
        } catch (e) {
            display_error(e);
        }
    };

    const file = document.getElementById("file_input").files[0];
    if (file !== undefined) {
        reader.readAsText(file);
    }

    document.getElementById("file_input").value = '';
}

async function send_feature_command(command, fields = [], version = CONFIG_VERSION) {
    let buffer = new ArrayBuffer(CONFIG_SIZE);
    let dataview = new DataView(buffer);
    dataview.setUint8(0, version);
    dataview.setUint8(1, command);
    let pos = 2;
    for (const [type, value] of fields) {
        switch (type) {
            case UINT8:
                dataview.setUint8(pos, value);
                pos += 1;
                break;
            case UINT16:
                dataview.setUint16(pos, value, true);
                pos += 2;
                break;
            case UINT32:
                dataview.setUint32(pos, value, true);
                pos += 4;
                break;
            case INT32:
                dataview.setInt32(pos, value, true);
                pos += 4;
                break;
        }
    }
    add_crc(dataview);

    if (serial_port != null && serial_writer != null) {
        const frame = new Uint8Array(3 + CONFIG_SIZE);
        frame[0] = CDC_SYNC0;
        frame[1] = CDC_SYNC1;
        frame[2] = CDC_MSG_SET_FEATURE;
        frame.set(new Uint8Array(buffer), 3);

        if (command === RESET_INTO_BOOTSEL) {
            try {
                await serial_writer.write(frame);
            } catch (_e) {
                // Device reboots immediately into BOOTSEL
            }
            return;
        }

        const ack_promise = new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                if (serial_pending_ack && serial_pending_ack.resolve === resolve) {
                    serial_pending_ack = null;
                }
                reject(new Error('Timed out waiting for serial device acknowledgement.'));
            }, CDC_RESPONSE_TIMEOUT_MS);
            serial_pending_ack = { resolve, reject, timer };
        });

        try {
            await serial_writer.write(frame);
        } catch (err) {
            if (serial_pending_ack != null) {
                clearTimeout(serial_pending_ack.timer);
                serial_pending_ack = null;
            }
            throw err;
        }
        await ack_promise;
        return;
    }

    await device.sendFeatureReport(REPORT_ID_CONFIG, buffer);
}

async function read_config_feature(fields = []) {
    let attempts_left = 10;
    let delay = 2;
    let data;
    while (true) {
        if (serial_port != null && serial_writer != null) {
            const resp_promise = new Promise((resolve, reject) => {
                const timer = setTimeout(() => {
                    if (serial_pending_get && serial_pending_get.resolve === resolve) {
                        serial_pending_get = null;
                    }
                    reject(new Error('Timed out waiting for serial device response.'));
                }, CDC_RESPONSE_TIMEOUT_MS);
                serial_pending_get = { resolve, reject, timer };
            });

            try {
                await serial_writer.write(new Uint8Array([CDC_SYNC0, CDC_SYNC1, CDC_MSG_GET_FEATURE]));
            } catch (err) {
                if (serial_pending_get != null) {
                    clearTimeout(serial_pending_get.timer);
                    serial_pending_get = null;
                }
                throw err;
            }
            data = await resp_promise;
        } else {
            const data_with_report_id = await device.receiveFeatureReport(REPORT_ID_CONFIG);
            data = new DataView(data_with_report_id.buffer, 1);
        }
        if (data.byteLength > 0) {
            break;
        } else {
            if ((--attempts_left) > 0) {
                await (new Promise(resolve => setTimeout(resolve, delay)));
                delay *= 2;
                continue;
            }
            throw new Error('Error in read_config_feature (given up retrying).');
        }
    }
    check_crc(data);
    let ret = [];
    let pos = 0;
    for (const type of fields) {
        switch (type) {
            case UINT8:
                ret.push(data.getUint8(pos));
                pos += 1;
                break;
            case UINT16:
                ret.push(data.getUint16(pos, true));
                pos += 2;
                break;
            case UINT32:
                ret.push(data.getUint32(pos, true));
                pos += 4;
                break;
            case INT32:
                ret.push(data.getInt32(pos, true));
                pos += 4;
                break;
        }
    }
    return ret;
}

function clear_error() {
    document.getElementById("error").classList.add("d-none");
}

function display_error(message) {
    document.getElementById("error").innerText = message;
    document.getElementById("error").classList.remove("d-none");
}

function display_error_html(message) {
    document.getElementById("error").innerHTML = message;
    document.getElementById("error").classList.remove("d-none");
}

function clear_info_notice() {
    const el = document.getElementById("info_notice");
    if (el) {
        el.classList.add("d-none");
    }
}

function display_info_notice(message) {
    const el = document.getElementById("info_notice");
    const text = document.getElementById("info_notice_text");
    if (el && text) {
        text.innerText = message;
        el.classList.remove("d-none");
    }
}

function count_active_mappings(cfg) {
    if (!cfg || !Array.isArray(cfg['mappings'])) {
        return 0;
    }
    return cfg['mappings'].filter((m) =>
        m && (m['source_usage'] !== '0x00000000' || m['target_usage'] !== '0x00000000')
    ).length;
}

function is_meaningful_config(cfg) {
    if (!cfg) {
        return false;
    }
    if (count_active_mappings(cfg) > 0) {
        return true;
    }
    if (Array.isArray(cfg['macros']) && cfg['macros'].some((m) => Array.isArray(m) && m.length > 0)) {
        return true;
    }
    if (Array.isArray(cfg['expressions']) && cfg['expressions'].some((e) => typeof e === 'string' && e.trim().length > 0)) {
        return true;
    }
    if (Array.isArray(cfg['quirks']) && cfg['quirks'].length > 0) {
        return true;
    }
    if ((cfg['our_descriptor_number'] || 0) !== 0) {
        return true;
    }
    return false;
}

function load_config_backups() {
    try {
        const raw = localStorage.getItem(CONFIG_BACKUPS_STORAGE_KEY);
        if (!raw) {
            return [];
        }
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch (_e) {
        return [];
    }
}

function save_config_backup(reason, cfg_obj) {
    if (!is_meaningful_config(cfg_obj)) {
        return;
    }
    try {
        const snapshot = structuredClone(cfg_obj);
        const serialized = JSON.stringify(snapshot);
        const backups = load_config_backups();
        if (backups.length > 0 && JSON.stringify(backups[0].config) === serialized) {
            backups[0].timestamp = new Date().toISOString();
            backups[0].reason = reason;
        } else {
            backups.unshift({
                id: Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6),
                timestamp: new Date().toISOString(),
                reason: reason,
                mapping_count: Array.isArray(snapshot['mappings']) ? snapshot['mappings'].length : 0,
                descriptor_number: snapshot['our_descriptor_number'] || 0,
                config: snapshot,
            });
            if (backups.length > MAX_CONFIG_BACKUPS) {
                backups.length = MAX_CONFIG_BACKUPS;
            }
        }
        localStorage.setItem(CONFIG_BACKUPS_STORAGE_KEY, JSON.stringify(backups));
    } catch (_e) {
        // Ignore storage quota / private-mode errors
    }
}

function descriptor_mode_label(mode_num) {
    const dropdown = document.getElementById('our_descriptor_number_dropdown');
    if (dropdown) {
        const opt = dropdown.querySelector('option[value="' + mode_num + '"]');
        if (opt) {
            return opt.textContent;
        }
    }
    return 'Mode ' + mode_num;
}

function download_backup_json(entry) {
    const element = document.createElement('a');
    element.setAttribute('href', 'data:application/json,' + encodeURIComponent(JSON.stringify(entry.config, null, 4)));
    const stamp = (entry.timestamp || '').replace(/[:.]/g, '-').slice(0, 19);
    element.setAttribute('download', 'hid-remapper-backup-' + (stamp || 'snapshot') + '.json');
    element.style.display = 'none';
    document.body.appendChild(element);
    element.click();
    document.body.removeChild(element);
}

function restore_config_backup(entry) {
    try {
        check_json_version(entry.config['version']);
        config = structuredClone(entry.config);
        ui_state.sort_key = 'custom';
        update_sort_controls_ui();
        set_dirty(true);
        maybe_auto_expand_layers('restored backup');
        set_ui_state();
        validate_ui_expressions();
        if (backup_modal) {
            backup_modal.hide();
        }
        switch_to_mappings_tab();
        const formatted = entry.timestamp ? new Date(entry.timestamp).toLocaleString() : 'saved snapshot';
        display_info_notice('Restored auto-backup from ' + formatted + '. Click "Save to device" to write it to your HID Remapper.');
    } catch (e) {
        display_error(e);
    }
}

function open_backup_modal() {
    clear_error();
    const backups = load_config_backups();
    const list_el = document.getElementById('backup_list_container');
    const empty_el = document.getElementById('backup_list_empty');
    clear_children(list_el);
    empty_el.classList.toggle('d-none', backups.length > 0);

    for (const entry of backups) {
        const item = document.createElement('div');
        item.className = 'list-group-item d-flex align-items-center justify-content-between gap-3 flex-wrap';

        const meta = document.createElement('div');
        const title = document.createElement('div');
        title.className = 'fw-semibold small';
        const formatted = entry.timestamp ? new Date(entry.timestamp).toLocaleString() : 'Unknown time';
        title.innerText = formatted + ' — ' + (entry.reason || 'Backup');

        const details = document.createElement('div');
        details.className = 'text-secondary small';
        const mcount = entry.mapping_count ?? (entry.config?.mappings?.length || 0);
        details.innerText = mcount + (mcount === 1 ? ' mapping' : ' mappings') + ' · ' + descriptor_mode_label(entry.descriptor_number || 0);

        meta.appendChild(title);
        meta.appendChild(details);

        const actions = document.createElement('div');
        actions.className = 'd-flex gap-2 flex-shrink-0';

        const export_btn = document.createElement('button');
        export_btn.type = 'button';
        export_btn.className = 'btn btn-surface btn-sm';
        export_btn.innerText = 'Export JSON';
        export_btn.addEventListener('click', () => download_backup_json(entry));

        const restore_btn = document.createElement('button');
        restore_btn.type = 'button';
        restore_btn.className = 'btn btn-primary btn-sm';
        restore_btn.innerText = 'Restore';
        restore_btn.addEventListener('click', () => restore_config_backup(entry));

        actions.appendChild(export_btn);
        actions.appendChild(restore_btn);

        item.appendChild(meta);
        item.appendChild(actions);
        list_el.appendChild(item);
    }

    if (backup_modal) {
        backup_modal.show();
    }
}

function check_crc(data) {
    if (data.getUint32(CONFIG_SIZE - 4, true) != crc32(data, CONFIG_SIZE - 4)) {
        throw new Error('CRC error.');
    }
}

function add_crc(data) {
    data.setUint32(CONFIG_SIZE - 4, crc32(data, CONFIG_SIZE - 4), true);
}

function check_json_version(config_version) {
    if (!([3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18].includes(config_version))) {
        throw new Error("Incompatible version.");
    }
}

function check_received_version(config_version) {
    if (config_version != CONFIG_VERSION) {
        throw new Error("Incompatible version.");
    }
}

async function check_device_version() {
    // For versions <=3, this isn't a reliable way of checking the config version of the
    // device because it could be version X, ignore our GET_CONFIG call with version Y and
    // just happen to have Y at the right place in the buffer from some previous call done
    // by some other software.
    for (const version of [CONFIG_VERSION, 17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2]) {
        await send_feature_command(GET_CONFIG, [], version);
        const [received_version] = await read_config_feature([UINT8]);
        if (received_version == version) {
            if (version == CONFIG_VERSION) {
                return true;
            }
            display_error_html('<p>Incompatible version (' + version + ').</p>' +
                '<p>Please consider upgrading your HID Remapper firmware to the <a href="https://github.com/jfedor2/hid-remapper/releases/latest">latest version</a>.</p>' +
                '<p>Alternatively, click <a href="v' + version + '/">here</a> for an older version of the configuration tool that should be compatible with your device.</p>' +
                '<p class="mb-0">(You can also use the older version of the configuration tool to put your HID Remapper in firmware flashing mode and upgrade the firmware.)</p>');
            return false;
        }
    }

    display_error_html('<p>Incompatible version.</p><p class="mb-0">You might have a newer version of the firmware on your HID Remapper than this configuration tool was made for.</p>');
    return false;
}

function clear_children(element) {
    while (element.firstChild) {
        element.removeChild(element.firstChild);
    }
}

function delete_mapping(mapping) {
    return function () {
        config['mappings'] = config['mappings'].filter(x => x !== mapping);
        mark_dirty();
        set_mappings_ui_state();
    };
}

function sticky_onclick(mapping, element) {
    return function () {
        mapping['sticky'] = element.checked;
        set_forced_layers(mapping, element.closest(".mapping_container"));
        mark_dirty();
        if (ui_state.group_by_layer || ui_state.filter_layer !== 'all' || ui_state.search_query.trim() !== '') {
            set_mappings_ui_state();
        }
    };
}

function tap_onclick(mapping, element) {
    return function () {
        mapping['tap'] = element.checked;
        mark_dirty();
        if (ui_state.search_query.trim() !== '') {
            set_mappings_ui_state();
        }
    };
}

function hold_onclick(mapping, element) {
    return function () {
        mapping['hold'] = element.checked;
        mark_dirty();
        if (ui_state.search_query.trim() !== '') {
            set_mappings_ui_state();
        }
    };
}

function scaling_onchange(mapping, element) {
    return function () {
        mapping['scaling'] = element.value === '' ? DEFAULT_SCALING : Math.round(parseFloat(element.value) * 1000);
        mark_dirty();
    };
}

function layer_checkbox_onchange(mapping, element, layer) {
    return function () {
        if (element.checked) {
            if (!mapping['layers'].includes(layer)) {
                mapping['layers'].push(layer);
                mapping['layers'].sort((a, b) => a - b);
            }
        } else {
            mapping['layers'] = mapping['layers'].filter((x) => x != layer);
        }
        mark_dirty();
        if (ui_state.group_by_layer || ui_state.filter_layer !== 'all' || ui_state.search_query.trim() !== '') {
            set_mappings_ui_state();
        } else {
            update_layer_filter_bar_ui();
        }
    };
}

function expression_onchange(i) {
    const ui_to_json = function (op) {
        if (op.startsWith('/*')) {
            return op;
        }
        if (op.toLowerCase().startsWith('0x')) {
            if (isNaN(parseInt(op, 16))) {
                throw new Error('Invalid expression: "' + op + '"');
            }
            return op;
        }
        if (/^[0-9-]/.test(op)) {
            const x = parseFloat(op);
            if (isNaN(x)) {
                throw new Error('Invalid expression: "' + op + '"');
            }
            return Math.round(x * 1000).toString();
        }
        if ((op.toUpperCase() in ops) && !['PUSH', 'PUSH_USAGE'].includes(op.toUpperCase())) {
            return op.toLowerCase();
        }
        throw new Error('Invalid expression: "' + op + '"');
    }

    return function () {
        const expr_input = document.getElementById('expression_' + i).querySelector('.expression_input');
        try {
            config['expressions'][i] =
                [...expr_input.value.matchAll(expr_re).map(x => [
                    x[1],
                    ...x[2].replace(/\n/g, " eol ").split(/\s+/)
                ])].flat().filter((x) => (x.length > 0)).map(ui_to_json).join(' ');
            expr_input.classList.remove('is-invalid');
        } catch (e) {
            expr_input.classList.add('is-invalid');
            config['expressions'][i] = '';
        }
    }
}

function show_usage_modal(mapping_, source_or_target, element_) {
    return function () {
        // When set_mappings_ui_state() recreates the elements, it will update modal_return_element to
        // the correct element for the mapping we save in modal_return_mapping here.
        modal_return_mapping = mapping_;
        modal_return_element = element_;
        // XXX it would be better not to do this every time we show the modal
        const modal_element = document.getElementById(
            (source_or_target == 'source' ? 'source' : 'target') + '_usage_modal');
        const modal_ = source_or_target == 'source' ? source_modal : target_modal;
        modal_element.querySelectorAll('.usage_button').forEach((button) => {
            let clone = button.cloneNode(true);
            button.parentNode.replaceChild(clone, button); // to clear existing event listeners
            clone.addEventListener("click", function () {
                const mapping = modal_return_mapping;
                const element = (source_or_target == 'macro_item') ? modal_return_element :
                    modal_return_element.querySelector('.' + source_or_target + '_button');
                let usage = clone.getAttribute('data-hid-usage');
                if (mapping !== null) {
                    mapping[source_or_target + '_usage'] = usage;
                }
                element.querySelector('.button_label').innerText =
                    source_or_target == "source" ? readable_usage_name(usage) : readable_target_usage_name(usage);

                element.title = usage;

                if (source_or_target == "target") {
                    set_forced_layers(mapping, element.closest(".mapping_container"));
                    const usage_int = parseInt(usage, 16);
                    if (((usage_int & 0xFFFF0000) >>> 0) == LAYERS_USAGE_PAGE) {
                        const target_layer = usage_int & 0xFFFF;
                        if (target_layer < NLAYERS && target_layer >= ui_state.visible_layers) {
                            set_visible_layers(target_layer + 1, {
                                persist: true,
                                autoExpandedReason: 'Layer ' + target_layer + ' selected',
                            });
                        }
                    }
                }

                if (source_or_target == "source") {
                    set_forced_flags(mapping, element.closest(".mapping_container"));
                }

                if (source_or_target == "macro_item") {
                    element.setAttribute('data-hid-usage', usage);
                    set_macros_config_from_ui_state();
                } else {
                    mark_dirty();
                    if (ui_state.group_by_layer || ui_state.filter_layer !== 'all' || ui_state.search_query.trim() !== '') {
                        set_mappings_ui_state();
                    }
                }

                modal_.hide();
            });
        });
        const hub_port_container = modal_element.querySelector('.hub_port_container');
        if (source_or_target == "macro_item") {
            hub_port_container.querySelectorAll('.hub_port_inputs').forEach((x) => x.classList.add('d-none'));
        } else {
            if (source_or_target == "target") {
                hub_port_container.querySelectorAll('.hub_port_inputs').forEach((x) => x.classList.remove('d-none'));
            }
            const hub_port_dropdown = hub_port_container.querySelector('.hub_port_dropdown');
            const clone = hub_port_dropdown.cloneNode(true);
            hub_port_dropdown.parentElement.replaceChild(clone, hub_port_dropdown); // to clear existing event listeners
            clone.value = mapping_[source_or_target + '_port'];
            clone.addEventListener("change", function () {
                const mapping = modal_return_mapping;
                const element = modal_return_element.querySelector('.' + source_or_target + '_button');
                const hub_port = parseInt(clone.value, 10)
                set_port_badge(element, hub_port);
                mapping[source_or_target + '_port'] = hub_port;
                mark_dirty();
            });
        }
        modal_.show();
    };
}

function add_empty_mapping(source_usage = '0x00000000') {
    let default_layers = [0];
    if (ui_state.filter_layer !== 'all' && ui_state.filter_layer !== 'none') {
        default_layers = [parseInt(ui_state.filter_layer, 10)];
    } else if (ui_state.filter_layer === 'none') {
        default_layers = [];
    }
    let new_mapping = {
        'source_usage': source_usage,
        'target_usage': '0x00000000',
        'layers': default_layers,
        'sticky': false,
        'tap': false,
        'hold': false,
        'scaling': DEFAULT_SCALING,
        'source_port': 0,
        'target_port': 0,
    };
    config['mappings'].push(new_mapping);
    ui_state.collapsed_groups.delete(get_primary_layer_key(new_mapping));
    ui_state.sort_key = 'custom';
    ui_state.last_moved_mapping = new_mapping;
    update_sort_controls_ui();
    mark_dirty();
    set_mappings_ui_state();
}

function add_mapping_onclick() {
    add_empty_mapping();
}

function map_this_onclick(usage) {
    return function () {
        add_empty_mapping(usage);
        switch_to_mappings_tab();
        // XXX scroll to bottom and flash the mapping if we know how?
    }
}

function set_label_groups_visibility() {
    document.getElementById('source_usage_modal').querySelector('.mouse_usages').classList.toggle('d-none', config['input_labels'] != 0);
    document.getElementById('source_usage_modal').querySelector('.gamepad_usages').classList.toggle('d-none', config['input_labels'] != 1);
    usage_search_onchange(document.getElementById('source_usage_modal').querySelector('.usage_search_box'))();
}

function setup_usages_modals() {
    setup_usage_modal('source');
    setup_usage_modal('target');
    set_label_groups_visibility();
}

function setup_usage_modal(source_or_target) {
    const modal_element = document.getElementById(source_or_target + '_usage_modal');
    let usage_classes = {
        'mouse': modal_element.querySelector('.mouse_usages'),
        'gamepad': modal_element.querySelector('.gamepad_usages'),
        'keyboard': modal_element.querySelector('.keyboard_usages'),
        'media': modal_element.querySelector('.media_usages'),
        'other': modal_element.querySelector('.other_usages'),
        'extra': modal_element.querySelector('.extra_usages'),
    };
    for (const [usage_class, element] of Object.entries(usage_classes)) {
        clear_children(element);
    }
    let template = document.getElementById('usage_button_template');
    const add_usage_buttons = (relevant_usages) => {
        for (const [usage, usage_def] of Object.entries(relevant_usages)) {
            let clone = template.content.cloneNode(true).firstElementChild;
            clone.innerText = usage_def['name'];
            clone.title = usage;
            clone.setAttribute('data-hid-usage', usage);
            usage_classes[usage_def['class']].appendChild(clone);
        }
    }

    let known_usages;
    if (source_or_target == 'source') {
        add_usage_buttons(usages['source_0']);
        add_usage_buttons(usages['source_1']);
        add_usage_buttons(usages['source']);
        known_usages = { ...usages['source_0'], ...usages['source_1'], ...usages['source'] };
    } else {
        add_usage_buttons(usages[config['our_descriptor_number']]);
        known_usages = usages[config['our_descriptor_number']];
    }

    for (const usage_ of extra_usages[source_or_target]) {
        if (!(usage_ in known_usages)) {
            let clone = template.content.cloneNode(true).firstElementChild;
            clone.innerText = readable_usage_name(usage_);
            clone.title = usage_;
            clone.setAttribute('data-hid-usage', usage_);
            usage_classes['extra'].appendChild(clone);
        }
    }

    const search_box = modal_element.querySelector('.usage_search_box');
    search_box.addEventListener("keyup", usage_search_onchange(search_box));
    search_box.addEventListener("keydown", (e) => {
        if (e.key == 'Enter') {
            modal_element.querySelectorAll('.usage_button').forEach((usage_button) => {
                if (usage_button.hasAttribute('data-preferred-result')) {
                    usage_button.click();
                }
            });
        }
    });
    modal_element.addEventListener('show.bs.modal', () => {
        search_box.value = "";
        usage_search_onchange(search_box)();
    });
    modal_element.addEventListener('shown.bs.modal', () => {
        search_box.focus();
    });
}

function setup_macros() {
    const macros_container = document.getElementById('macros_container');
    let template = document.getElementById('macro_template');
    for (let i = 0; i < NMACROS; i++) {
        let clone = template.content.cloneNode(true).firstElementChild;
        clone.id = 'macro_' + i;
        clone.querySelector('.accordion-button').setAttribute('data-bs-target', '#collapse_' + i);
        clone.querySelector('.accordion-button').querySelector('.macro_name').innerText = 'Macro ' + (i + 1);
        clone.querySelector('.accordion-collapse').id = 'collapse_' + i;
        clone.querySelector('.add_macro_entry').addEventListener("click", () => {
            const entry_element = add_macro_entry(clone);
            add_macro_item(entry_element);
            set_macros_config_from_ui_state();
        });
        macros_container.appendChild(clone);
    }
}

function add_macro_entry(element) {
    const template = document.getElementById('macro_entry_template');
    const clone = template.content.cloneNode(true).firstElementChild;
    clone.querySelector('.add_macro_item').addEventListener("click", () => {
        add_macro_item(clone);
        set_macros_config_from_ui_state();
    });
    element.querySelector('.macro_entries').appendChild(clone);
    return clone;
}

function add_macro_item(element) {
    const template = document.getElementById('macro_item_template');
    const clone = template.content.cloneNode(true).firstElementChild;
    const button = clone.querySelector('.macro_item_usage');
    button.addEventListener("click", show_usage_modal(null, 'macro_item', button));
    clone.querySelector('.delete_macro_item').addEventListener("click", () => {
        delete_macro_item(clone);
        set_macros_config_from_ui_state();
    });
    element.insertBefore(clone, element.querySelector(".add_item_container"));
    return clone;
}

function delete_macro_item(element) {
    const parent = element.parentNode;
    parent.removeChild(element);
    if (parent.querySelectorAll('.macro_item').length == 0) {
        const macro_entry = parent.closest('.macro_entry');
        macro_entry.parentNode.removeChild(macro_entry);
    }
}

function set_macros_config_from_ui_state() {
    config['macros'] = [];
    for (let i = 0; i < NMACROS; i++) {
        let macro = [];
        const macro_element = document.querySelector('#macro_' + i);
        for (const entry_element of macro_element.querySelectorAll('.macro_entry')) {
            let entry = [];
            for (const item_element of entry_element.querySelectorAll('.macro_item_usage')) {
                const usage = item_element.getAttribute('data-hid-usage');
                if (usage != '0x00000000') {
                    entry.push(usage);
                }
            }
            macro.push(entry);
        }
        config['macros'].push(macro);
    }

    set_macro_previews();
}

function setup_expressions() {
    const expr_container = document.getElementById('expressions_container');
    let template = document.getElementById('expression_template');
    for (let i = 0; i < NEXPRESSIONS; i++) {
        let clone = template.content.cloneNode(true).firstElementChild;
        clone.id = 'expression_' + i;
        clone.querySelector('.expression_label').innerText = 'Expression ' + (i + 1);
        clone.querySelector('.expression_input').addEventListener("input", expression_onchange(i));
        expr_container.appendChild(clone);
    }
}

function partial_scroll_timeout_onchange() {
    let value = document.getElementById('partial_scroll_timeout_input').value;
    if (value === '') {
        value = DEFAULT_PARTIAL_SCROLL_TIMEOUT;
    } else {
        value = Math.round(value * 1000);
    }
    config['partial_scroll_timeout'] = value;
}

function tap_hold_threshold_onchange() {
    let value = document.getElementById('tap_hold_threshold_input').value;
    if (value === '') {
        value = DEFAULT_TAP_HOLD_THRESHOLD;
    } else {
        value = Math.round(value * 1000);
    }
    config['tap_hold_threshold'] = value;
}

function gpio_debounce_time_onchange() {
    let value = parseInt(document.getElementById('gpio_debounce_time_input').value, 10);
    if (isNaN(value)) {
        value = DEFAULT_GPIO_DEBOUNCE_TIME;
    }
    config['gpio_debounce_time_ms'] = value;
}

function unmapped_passthrough_onchange() {
    config['unmapped_passthrough_layers'] = [];
    for (let i = 0; i < NLAYERS; i++) {
        if (document.getElementById("unmapped_passthrough_checkbox" + i).checked) {
            config['unmapped_passthrough_layers'].push(i);
        }
    }
}

function interval_override_onchange() {
    config['interval_override'] = parseInt(document.getElementById("interval_override_dropdown").value, 10);
    mark_dirty();
}

function our_descriptor_number_onchange() {
    config['our_descriptor_number'] = parseInt(document.getElementById("our_descriptor_number_dropdown").value, 10);
    mark_dirty();
    set_ui_state();
}

function gpio_output_mode_onchange() {
    config['gpio_output_mode'] = parseInt(document.getElementById("gpio_output_mode_dropdown").value, 10);
    mark_dirty();
}

function ignore_auth_dev_inputs_onchange() {
    config['ignore_auth_dev_inputs'] = document.getElementById("ignore_auth_dev_inputs_checkbox").checked;
    mark_dirty();
}

function normalize_gamepad_inputs_onchange() {
    config['normalize_gamepad_inputs'] = document.getElementById("normalize_gamepad_inputs_checkbox").checked;
    mark_dirty();
}

function macro_entry_duration_onchange() {
    let value = parseInt(document.getElementById("macro_entry_duration_input").value, 10);
    if (isNaN(value)) {
        value = DEFAULT_MACRO_ENTRY_DURATION;
    }
    if (value < 1) {
        value = 1;
    }
    if (value > 256) {
        value = 256;
    }
    config['macro_entry_duration'] = value;
    mark_dirty();
}

function input_labels_onchange(element_id) {
    return function () {
        config['input_labels'] = parseInt(document.getElementById(element_id).value, 10);
        document.getElementById("input_labels_dropdown").value = config['input_labels'];
        document.getElementById("input_labels_modal_dropdown").value = config['input_labels'];
        set_mappings_ui_state();
        set_label_groups_visibility();
    }
}

function load_example(n) {
    config = structuredClone(examples[n]['config']);
    ui_state.sort_key = 'custom';
    update_sort_controls_ui();
    set_dirty(true);
    maybe_auto_expand_layers('example preset');
    set_ui_state();
    validate_ui_expressions();
    switch_to_mappings_tab();
}

function setup_examples() {
    const element = document.getElementById("examples");
    const template = document.getElementById("example_template");
    for (let i = 0; i < examples.length; i++) {
        const clone = template.content.cloneNode(true).firstElementChild;
        const link = clone.querySelector('a');
        link.innerText = examples[i]['description'];
        link.addEventListener("click", () => load_example(i));
        element.appendChild(clone);
    }
}

function hid_on_disconnect(event) {
    if (event.device === device) {
        device = null;
        device_config_loaded = false;
        last_device_descriptor_number = null;
        device_buttons_set_disabled_state(!is_device_connected());
    }
}

function serial_on_disconnect(event) {
    if ((serial_port != null) && (event.target === serial_port)) {
        close_serial_port();
        device_config_loaded = false;
        last_device_descriptor_number = null;
        device_buttons_set_disabled_state(!is_device_connected());
    }
}

function device_buttons_set_disabled_state(state) {
    document.getElementById("load_from_device").disabled = state;
    document.getElementById("save_to_device").disabled = state;
    document.getElementById("flash_firmware").disabled = state;
    document.getElementById("flash_b_side").disabled = state;
    document.getElementById("pair_new_device").disabled = state;
    document.getElementById("clear_bonds").disabled = state;
}

function bluetooth_buttons_set_visibility(visible) {
    document.getElementById("pair_new_device_container").classList.toggle("d-none", !visible);
    document.getElementById("clear_bonds_container").classList.toggle("d-none", !visible);
    document.getElementById("flash_b_side_container").classList.toggle("d-none", visible);
}

function mask_to_layer_list(layer_mask) {
    let layers = [];
    for (let i = 0; i < NLAYERS; i++) {
        if ((layer_mask & (1 << i)) != 0) {
            layers.push(i);
        }
    }
    return layers;
}

function layer_list_to_mask(layers) {
    let layer_mask = 0;

    for (const layer of layers) {
        layer_mask |= (1 << layer);
    }

    return layer_mask;
}

function readable_usage_name(usage, default_to_hex = true) {
    if (usage in usages['source_' + config['input_labels']]) {
        return usages['source_' + config['input_labels']][usage]['name'];
    }
    if (usage in usages['source']) {
        return usages['source'][usage]['name'];
    }
    if (usage in usages['source_extra']) {
        return usages['source_extra'][usage]['name'];
    }
    if (((usage & 0xFFFF0000) >>> 0) == BUTTON_USAGE_PAGE) {
        return 'Button ' + (usage & 0xFFFF);
    }
    if (((usage & 0xFFFF0000) >>> 0) == MIDI_USAGE_PAGE) {
        const status = (usage >> 8) & 0xF0;
        const channel = (usage >> 8) & 0x0F;
        const prefix = 'MIDI CH' + channel;
        switch (status) {
            case 0x90:
                return prefix + ' note ' + (usage & 0xFF);
            case 0xA0:
                return prefix + ' PKP ' + (usage & 0xFF);
            case 0xB0:
                return prefix + ' CC' + (usage & 0xFF);
            case 0xC0:
                return prefix + ' program';
            case 0xD0:
                return prefix + ' CP';
            case 0xE0:
                return prefix + ' PB';
        }
    }
    return default_to_hex ? usage : '';
}

function readable_target_usage_name(usage) {
    return (usage in usages[config['our_descriptor_number']]) ? usages[config['our_descriptor_number']][usage]['name'] : usage;
}

function set_forced_layers(mapping, mapping_container) {
    for (let i = 0; i < NLAYERS; i++) {
        mapping_container.querySelector(".layer_checkbox" + i).disabled = false;
    }
    const usage_int = parseInt(mapping['target_usage'], 16);
    if (((usage_int & 0xFFFF0000) >>> 0) == LAYERS_USAGE_PAGE) {
        const layer = usage_int & 0xFFFF;
        if (layer < NLAYERS) {
            const layer_checkbox = mapping_container.querySelector(".layer_checkbox" + layer);
            if (mapping['sticky']) {
                mapping['layers'] = mapping['layers'].filter((x) => x != layer);
                layer_checkbox.checked = false;
            } else {
                if (!mapping['layers'].includes(layer)) {
                    mapping['layers'].push(layer);
                    mapping['layers'].sort((a, b) => a - b);
                }
                layer_checkbox.checked = true;
            }
            layer_checkbox.disabled = true;
        }
    }
}

function set_forced_flags(mapping, mapping_container) {
    mapping_container.querySelector(".sticky_checkbox").disabled = false;
    mapping_container.querySelector(".tap_checkbox").disabled = false;
    mapping_container.querySelector(".hold_checkbox").disabled = false;
    const usage_int = parseInt(mapping['source_usage'], 16);
    if (((usage_int & 0xFFFF0000) >>> 0) == EXPR_USAGE_PAGE) {
        mapping_container.querySelector(".sticky_checkbox").checked = false;
        mapping_container.querySelector(".tap_checkbox").checked = false;
        mapping_container.querySelector(".hold_checkbox").checked = false;
        mapping_container.querySelector(".sticky_checkbox").disabled = true;
        mapping_container.querySelector(".tap_checkbox").disabled = true;
        mapping_container.querySelector(".hold_checkbox").disabled = true;
        mapping['sticky'] = false;
        mapping['tap'] = false;
        mapping['hold'] = false;
    }
}

function switch_to_mappings_tab() {
    bootstrap.Tab.getOrCreateInstance(document.getElementById("nav-mappings-tab")).show();
}

function expr_to_elems(expr) {
    const convert_elem = function (elem) {
        if (elem.toLowerCase().startsWith('0x')) {
            return [ops["PUSH_USAGE"], parseInt(elem, 16)];
        }
        if (/^[0-9-]/.test(elem)) {
            return [ops["PUSH"], parseInt(elem, 10)];
        }
        if (elem.toUpperCase() in ops) {
            return [ops[elem.toUpperCase()]];
        }
        throw new Error('Invalid expression: "' + elem + '"');
    }

    return [...expr.matchAll(expr_re).map(x => x[2])].join('').split(/\s+/).filter((x) => (x.length > 0)).map(convert_elem);
}

function validate_ui_expressions() {
    for (let i = 0; i < NEXPRESSIONS; i++) {
        expression_onchange(i)();
    }
}

function handle_monitor_report_data(data) {
    document.querySelectorAll('.monitor_row').forEach((element) => {
        element.classList.remove('bg-light');
    });
    for (let i = 0; i < 7; i++) {
        const usage = "0x" + data.getUint32(i * 9, true).toString(16).padStart(8, "0");
        const value = data.getInt32(i * 9 + 4, true);
        const hub_port = data.getUint8(i * 9 + 8);
        if (usage != 0) {
            update_monitor_ui(usage, value, hub_port);
        }
    }
}

function input_report_received(event) {
    if (event.reportId == REPORT_ID_MONITOR) {
        handle_monitor_report_data(event.data);
    }
}

function update_monitor_ui(usage, value, hub_port) {
    const element_id = 'monitor_usage_' + usage + '_' + hub_port;
    let element = document.getElementById(element_id);
    if (element == null) {
        const template = document.getElementById("monitor_template");
        const container = document.getElementById("monitor_container");
        element = template.content.cloneNode(true).firstElementChild;
        element.querySelector('.monitor_usage .usage_label').innerText = usage;
        const port_badge = element.querySelector('.monitor_usage .hub_port_badge');
        port_badge.innerText = hub_port;
        if ((hub_port == 0) || (hub_port == HUB_PORT_NONE)) {
            port_badge.classList.add('d-none');
        } else {
            port_badge.classList.remove('d-none');
        }
        element.querySelector('.monitor_readable_name').innerText = readable_usage_name(usage, false);
        element.querySelector('.map_this_button').addEventListener("click", map_this_onclick(usage));
        element.id = element_id;
        container.appendChild(element);
    }

    document.getElementById('monitor_header').classList.remove('d-none');

    element.querySelector('.monitor_last_value').innerText = value;
    element.classList.add('bg-light');
    const key = usage + '_' + hub_port;
    if (!(key in monitor_min_val) || (value < monitor_min_val[key])) {
        monitor_min_val[key] = value;
        element.querySelector('.monitor_min_value').innerText = value;
    }
    if (!(key in monitor_max_val) || (value > monitor_max_val[key])) {
        monitor_max_val[key] = value;
        element.querySelector('.monitor_max_value').innerText = value;
    }
}

function monitor_clear() {
    clear_children(document.getElementById("monitor_container"));
    document.getElementById('monitor_header').classList.add('d-none');
    monitor_min_val = {};
    monitor_max_val = {};
}

async function set_monitor_enabled(enabled) {
    monitor_enabled = enabled;
    if (is_device_connected()) {
        await send_feature_command(SET_MONITOR_ENABLED, [[UINT8, monitor_enabled ? 1 : 0]]);
    }
}

async function monitor_tab_shown(event) {
    await set_monitor_enabled(true);
}

async function monitor_tab_hide(event) {
    await set_monitor_enabled(false);
}

function add_quirk(quirk) {
    const template = document.getElementById("quirk_template");
    const container = document.getElementById("quirks_container");
    const clone = template.content.cloneNode(true).firstElementChild;
    clone.querySelector(".delete_button").addEventListener("click", delete_quirk(quirk, clone));
    const vendor_id_input = clone.querySelector('.vendor_id_input');
    vendor_id_input.value = quirk['vendor_id'].replace(/^0[xX]/, '');
    vendor_id_input.addEventListener("change", quirk_hex_change('vendor_id', quirk, vendor_id_input));
    const product_id_input = clone.querySelector('.product_id_input');
    product_id_input.value = quirk['product_id'].replace(/^0[xX]/, '');
    product_id_input.addEventListener("change", quirk_hex_change('product_id', quirk, product_id_input));
    const interface_input = clone.querySelector('.interface_input');
    interface_input.value = quirk['interface'];
    interface_input.addEventListener("change", quirk_number_change('interface', quirk, interface_input));
    const report_id_input = clone.querySelector('.report_id_input');
    report_id_input.value = quirk['report_id'];
    report_id_input.addEventListener("change", quirk_number_change('report_id', quirk, report_id_input));
    const usage_input = clone.querySelector('.usage_input');
    usage_input.value = quirk['usage'].replace(/^0[xX]/, '');
    usage_input.addEventListener("change", quirk_hex_change('usage', quirk, usage_input));
    const size_input = clone.querySelector('.size_input');
    size_input.value = quirk['size'];
    size_input.addEventListener("change", quirk_number_change('size', quirk, size_input));
    const bitpos_input = clone.querySelector('.bitpos_input');
    bitpos_input.value = quirk['bitpos'];
    bitpos_input.addEventListener("change", quirk_number_change('bitpos', quirk, bitpos_input));
    const relative_checkbox = clone.querySelector(".relative_checkbox");
    relative_checkbox.checked = quirk['relative'];
    relative_checkbox.id = 'relative_checkbox' + unique_id_counter++;
    relative_checkbox.addEventListener("change", quick_checkbox_onclick('relative', quirk, relative_checkbox));
    clone.querySelector(".relative_checkbox_label").htmlFor = relative_checkbox.id;
    const signed_checkbox = clone.querySelector(".signed_checkbox");
    signed_checkbox.checked = quirk['signed'];
    signed_checkbox.id = 'signed_checkbox' + unique_id_counter++;
    signed_checkbox.addEventListener("change", quick_checkbox_onclick('signed', quirk, signed_checkbox));
    clone.querySelector(".signed_checkbox_label").htmlFor = signed_checkbox.id;
    container.appendChild(clone);
}

function quirk_hex_change(field_name, quirk, element) {
    return function () {
        if (/^[0-9a-fA-F]+$/.test(element.value)) {
            element.classList.remove('is-invalid');
            quirk[field_name] = '0x' + element.value;
        } else {
            element.classList.add('is-invalid');
            quirk[field_name] = '0x0000';
        }
    };
}

function quirk_number_change(field_name, quirk, element) {
    return function () {
        const value = parseInt(element.value, 10);
        if (isNaN(value)) {
            element.classList.add('is-invalid');
            quirk[field_name] = 0;
        } else {
            quirk[field_name] = value;
            element.classList.remove('is-invalid');
        }
    };
}

function quick_checkbox_onclick(field_name, quirk, element) {
    return function () {
        quirk[field_name] = element.checked;
    };
}

function add_empty_quirk() {
    let quirk = {
        "vendor_id": "0x0000",
        "product_id": "0x0000",
        "interface": 0,
        "report_id": 0,
        "usage": "0x00000000",
        "size": 0,
        "bitpos": 0,
        "relative": false,
        "signed": false
    };
    config['quirks'].push(quirk);
    add_quirk(quirk);
}

function delete_quirk(quirk, element) {
    return function () {
        config['quirks'] = config['quirks'].filter(x => x !== quirk);
        document.getElementById("quirks_container").removeChild(element);
    };
}

function set_quirks_ui_state() {
    clear_children(document.getElementById('quirks_container'));
    for (const quirk of config['quirks']) {
        add_quirk(quirk);
    }
}

// --- UI Preferences (localStorage), Adjustable 4-8 Layers, Organization, Drag & Drop ---

function load_ui_prefs() {
    try {
        const raw = window.localStorage.getItem(UI_PREFS_STORAGE_KEY);
        if (!raw) {
            return;
        }
        const parsed = JSON.parse(raw);
        if (typeof parsed.visible_layers === 'number' && !isNaN(parsed.visible_layers)) {
            ui_state.visible_layers = Math.min(NLAYERS, Math.max(MIN_VISIBLE_LAYERS, Math.round(parsed.visible_layers)));
        }
        if (typeof parsed.group_by_layer === 'boolean') {
            ui_state.group_by_layer = parsed.group_by_layer;
        }
        if (Array.isArray(parsed.collapsed_groups)) {
            ui_state.collapsed_groups = new Set(parsed.collapsed_groups.map(String));
        }
    } catch (_e) {
        // Ignore storage errors in restricted environments
    }
}

function save_ui_prefs() {
    try {
        window.localStorage.setItem(UI_PREFS_STORAGE_KEY, JSON.stringify({
            visible_layers: ui_state.visible_layers,
            group_by_layer: ui_state.group_by_layer,
            collapsed_groups: Array.from(ui_state.collapsed_groups),
        }));
    } catch (_e) {
        // Ignore storage errors in restricted environments
    }
}

function set_dirty(dirty) {
    ui_state.dirty = dirty;
    const notice = document.getElementById('unsaved_changes_notice');
    if (notice) {
        notice.classList.toggle('d-none', !dirty);
    }
}

function mark_dirty() {
    set_dirty(true);
}

function clear_auto_expand_notice() {
    if (ui_state.auto_expand_timeout_id != null) {
        clearTimeout(ui_state.auto_expand_timeout_id);
        ui_state.auto_expand_timeout_id = null;
    }
    const notice = document.getElementById('auto_expand_notice');
    if (notice) {
        notice.classList.add('d-none');
        notice.innerText = '';
    }
}

function show_auto_expand_notice(count, reason) {
    clear_auto_expand_notice();
    const notice = document.getElementById('auto_expand_notice');
    if (!notice) {
        return;
    }
    notice.innerText = '· Expanded to ' + count + ' layers (' + reason + ')';
    notice.classList.remove('d-none');
    ui_state.auto_expand_timeout_id = setTimeout(() => {
        notice.classList.add('d-none');
        ui_state.auto_expand_timeout_id = null;
    }, 6000);
}

function apply_visible_layers_to_controls() {
    const count = ui_state.visible_layers;
    const main_sel = document.getElementById('visible_layers_select');
    const settings_sel = document.getElementById('settings_visible_layers_select');
    if (main_sel) main_sel.value = String(count);
    if (settings_sel) settings_sel.value = String(count);

    document.querySelectorAll('.passthrough_layer_item[data-layer]').forEach((item) => {
        const layer = parseInt(item.getAttribute('data-layer'), 10);
        item.classList.toggle('d-none', layer >= count);
    });

    const summary = document.getElementById('visible_layers_summary');
    if (summary) {
        summary.innerText = 'Layers 0–' + (count - 1);
    }

    if (ui_state.filter_layer !== 'all' && ui_state.filter_layer !== 'none') {
        const active_num = parseInt(ui_state.filter_layer, 10);
        if (active_num >= count) {
            ui_state.filter_layer = 'all';
        }
    }
    update_layer_filter_bar_ui();
}

function set_visible_layers(count, { persist = true, autoExpandedReason = null } = {}) {
    const clamped = Math.min(NLAYERS, Math.max(MIN_VISIBLE_LAYERS, count));
    ui_state.visible_layers = clamped;
    apply_visible_layers_to_controls();
    if (persist) {
        save_ui_prefs();
    }
    if (autoExpandedReason) {
        show_auto_expand_notice(clamped, autoExpandedReason);
    }
    set_mappings_ui_state();
}

function compute_highest_used_layer() {
    let highest = 0;
    for (const mapping of config['mappings']) {
        for (const layer of mapping['layers']) {
            if (layer < NLAYERS && layer > highest) {
                highest = layer;
            }
        }
        const usage_int = parseInt(mapping['target_usage'], 16);
        if (((usage_int & 0xFFFF0000) >>> 0) == LAYERS_USAGE_PAGE) {
            const target_layer = usage_int & 0xFFFF;
            if (target_layer < NLAYERS && target_layer > highest) {
                highest = target_layer;
            }
        }
    }
    return highest;
}

function maybe_auto_expand_layers(reason) {
    const highest = compute_highest_used_layer();
    const needed = Math.min(NLAYERS, Math.max(MIN_VISIBLE_LAYERS, highest + 1));
    if (needed > ui_state.visible_layers) {
        ui_state.visible_layers = needed;
        apply_visible_layers_to_controls();
        save_ui_prefs();
        show_auto_expand_notice(needed, reason);
    }
}

function update_layer_filter_bar_ui() {
    const has_unassigned = config['mappings'].some((m) => m['layers'].length === 0);
    if (ui_state.filter_layer === 'none' && !has_unassigned) {
        ui_state.filter_layer = 'all';
    }
    document.querySelectorAll('#layer_filter_bar button[data-layer-filter]').forEach((btn) => {
        const val = btn.getAttribute('data-layer-filter');
        if (val === 'none') {
            btn.classList.toggle('d-none', !has_unassigned);
        } else if (val !== 'all') {
            const layer_num = parseInt(val, 10);
            btn.classList.toggle('d-none', layer_num >= ui_state.visible_layers);
        }
        btn.classList.toggle('active', val === ui_state.filter_layer);
    });
}

function update_mappings_summary_ui(visible_count, total_count) {
    const el = document.getElementById('mappings_count_text');
    if (!el) return;
    if (visible_count !== total_count) {
        el.innerText = 'Showing ' + visible_count + ' of ' + total_count + ' mappings';
    } else {
        el.innerText = total_count + (total_count === 1 ? ' mapping' : ' mappings');
    }
}

function update_group_toggle_ui() {
    const btn = document.getElementById('group_by_layer_toggle');
    if (btn) {
        btn.setAttribute('aria-pressed', ui_state.group_by_layer ? 'true' : 'false');
    }
    const expand_btn = document.getElementById('expand_all_groups_btn');
    const collapse_btn = document.getElementById('collapse_all_groups_btn');
    if (expand_btn) expand_btn.classList.toggle('d-none', !ui_state.group_by_layer);
    if (collapse_btn) collapse_btn.classList.toggle('d-none', !ui_state.group_by_layer);
}

function toggle_group_by_layer() {
    ui_state.group_by_layer = !ui_state.group_by_layer;
    update_group_toggle_ui();
    save_ui_prefs();
    set_mappings_ui_state();
}

function set_all_groups_collapsed(collapsed) {
    ui_state.collapsed_groups.clear();
    if (collapsed) {
        for (let i = 0; i < NLAYERS; i++) {
            ui_state.collapsed_groups.add(String(i));
        }
        ui_state.collapsed_groups.add('none');
    }
    save_ui_prefs();
    set_mappings_ui_state();
}

function reset_mapping_filters() {
    ui_state.filter_layer = 'all';
    ui_state.search_query = '';
    const search_input = document.getElementById('mapping_search_input');
    const search_clear = document.getElementById('mapping_search_clear');
    if (search_input) search_input.value = '';
    if (search_clear) search_clear.classList.add('d-none');
    update_layer_filter_bar_ui();
    set_mappings_ui_state();
}

function get_primary_layer_key(mapping) {
    if (!mapping['layers'] || mapping['layers'].length === 0) {
        return 'none';
    }
    return String(Math.min(...mapping['layers']));
}

function mapping_matches_filter(mapping) {
    if (ui_state.filter_layer === 'none') {
        if (mapping['layers'].length !== 0) {
            return false;
        }
    } else if (ui_state.filter_layer !== 'all') {
        const wanted_layer = parseInt(ui_state.filter_layer, 10);
        if (!mapping['layers'].includes(wanted_layer)) {
            return false;
        }
    }

    const query = ui_state.search_query.trim().toLowerCase();
    if (query.length === 0) {
        return true;
    }

    const source_name = ('source_name' in mapping ? mapping['source_name'] : readable_usage_name(mapping['source_usage'])).toLowerCase();
    const target_name = readable_target_usage_name(mapping['target_usage']).toLowerCase();
    const haystack = [
        source_name,
        target_name,
        mapping['source_usage'].toLowerCase(),
        mapping['target_usage'].toLowerCase(),
        mapping['source_port'] > 0 ? ('port ' + mapping['source_port'] + ' p' + mapping['source_port']) : '',
        mapping['target_port'] > 0 ? ('port ' + mapping['target_port'] + ' p' + mapping['target_port']) : '',
        mapping['layers'].map((l) => 'layer ' + l + ' l' + l).join(' '),
        mapping['sticky'] ? 'sticky' : '',
        mapping['tap'] ? 'tap' : '',
        mapping['hold'] ? 'hold' : '',
    ].join(' ');

    const tokens = query.split(/\s+/).filter(Boolean);
    return tokens.every((token) => haystack.includes(token));
}

function build_layer_groups(filtered_mappings) {
    const buckets = new Map();
    const show_empty_layers = (ui_state.filter_layer === 'all' && ui_state.search_query.trim() === '');

    if (show_empty_layers) {
        for (let i = 0; i < ui_state.visible_layers; i++) {
            buckets.set(String(i), []);
        }
    }

    for (const mapping of filtered_mappings) {
        const key = get_primary_layer_key(mapping);
        if (!buckets.has(key)) {
            buckets.set(key, []);
        }
        buckets.get(key).push(mapping);
    }

    const ordered_keys = Array.from(buckets.keys()).sort((a, b) => {
        if (a === 'none') return 1;
        if (b === 'none') return -1;
        return parseInt(a, 10) - parseInt(b, 10);
    });

    return ordered_keys.map((key) => ({
        key,
        title: key === 'none' ? 'Unassigned (no layer)' : (key === '0' ? 'Layer 0 · Base' : 'Layer ' + key),
        mappings: buckets.get(key),
    }));
}

function create_layer_group_header(group, is_collapsed) {
    const template = document.getElementById('layer_group_header_template');
    const header = template.content.cloneNode(true).firstElementChild;
    const toggle_btn = header.querySelector('.layer_group_toggle');
    const title_el = header.querySelector('.layer_group_title');
    const meta_el = header.querySelector('.layer_group_meta');
    const drop_hint = header.querySelector('.layer_group_drop_hint');

    title_el.innerText = group.title;
    const count = group.mappings.length;
    meta_el.innerText = '· ' + count + (count === 1 ? ' mapping' : ' mappings');
    header.classList.toggle('is-collapsed', is_collapsed);
    toggle_btn.setAttribute('aria-expanded', is_collapsed ? 'false' : 'true');

    toggle_btn.addEventListener('click', () => {
        if (ui_state.collapsed_groups.has(group.key)) {
            ui_state.collapsed_groups.delete(group.key);
        } else {
            ui_state.collapsed_groups.add(group.key);
        }
        save_ui_prefs();
        set_mappings_ui_state();
    });

    header.addEventListener('dragover', (e) => {
        if (!ui_state.dragged_mapping) {
            return;
        }
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        header.classList.add('drop-into-group');
        drop_hint.innerText = group.key === 'none' ? 'Drop to clear layers' : 'Move to Layer ' + group.key;
        drop_hint.classList.remove('d-none');
    });

    header.addEventListener('dragleave', (e) => {
        if (!header.contains(e.relatedTarget)) {
            header.classList.remove('drop-into-group');
            drop_hint.classList.add('d-none');
        }
    });

    header.addEventListener('drop', (e) => {
        e.preventDefault();
        clear_all_drag_classes();
        const dragged = ui_state.dragged_mapping;
        ui_state.dragged_mapping = null;
        if (!dragged) {
            return;
        }
        reassign_mapping_primary_layer(dragged, group.key);
        ui_state.collapsed_groups.delete(group.key);
        save_ui_prefs();

        const first_in_group = group.mappings.find((m) => m !== dragged);
        if (first_in_group) {
            reorder_mapping_relative_to(dragged, first_in_group, true);
        } else {
            ui_state.sort_key = 'custom';
            ui_state.last_moved_mapping = dragged;
            update_sort_controls_ui();
            mark_dirty();
            set_mappings_ui_state();
        }
    });

    return header;
}

function reassign_mapping_primary_layer(mapping, target_group_key) {
    const old_primary = get_primary_layer_key(mapping);
    if (old_primary === target_group_key) {
        return;
    }

    if (target_group_key === 'none') {
        mapping['layers'] = [];
    } else {
        const target_layer = parseInt(target_group_key, 10);
        // Keep higher layers >= target_layer, drop any layers below target_layer so target_layer becomes primary
        const preserved = mapping['layers'].filter((l) => l > target_layer);
        if (!preserved.includes(target_layer)) {
            preserved.push(target_layer);
        }
        preserved.sort((a, b) => a - b);
        mapping['layers'] = preserved;
    }

    // Re-enforce layer-trigger rules if target is a layer switch
    const usage_int = parseInt(mapping['target_usage'], 16);
    if (((usage_int & 0xFFFF0000) >>> 0) == LAYERS_USAGE_PAGE) {
        const forced_layer = usage_int & 0xFFFF;
        if (forced_layer < NLAYERS) {
            if (mapping['sticky']) {
                mapping['layers'] = mapping['layers'].filter((x) => x != forced_layer);
            } else if (!mapping['layers'].includes(forced_layer)) {
                mapping['layers'].push(forced_layer);
                mapping['layers'].sort((a, b) => a - b);
            }
        }
    }
}

function clear_all_drag_classes() {
    document.querySelectorAll('.mapping_container.is-dragging, .mapping_container.drop-before, .mapping_container.drop-after').forEach((el) => {
        el.classList.remove('is-dragging', 'drop-before', 'drop-after');
    });
    document.querySelectorAll('.layer_group_header.drop-into-group').forEach((el) => {
        el.classList.remove('drop-into-group');
        const hint = el.querySelector('.layer_group_drop_hint');
        if (hint) hint.classList.add('d-none');
    });
}

function reorder_mapping_relative_to(dragged, target, insert_before, focus_selector = null) {
    const list = config['mappings'];
    const from_idx = list.indexOf(dragged);
    if (from_idx === -1) return;

    list.splice(from_idx, 1);
    let to_idx = list.indexOf(target);
    if (to_idx === -1) {
        list.push(dragged);
    } else {
        if (!insert_before) {
            to_idx += 1;
        }
        list.splice(to_idx, 0, dragged);
    }

    ui_state.sort_key = 'custom';
    ui_state.last_moved_mapping = dragged;
    ui_state.last_moved_focus_selector = focus_selector;
    update_sort_controls_ui();
    mark_dirty();
    set_mappings_ui_state();
}

function move_mapping_in_scope(mapping, scope_list, direction, focus_selector) {
    const idx = scope_list.indexOf(mapping);
    if (idx === -1 || scope_list.length <= 1) return;

    let target = null;
    let insert_before = true;
    if (direction === 'top' && idx > 0) {
        target = scope_list[0];
        insert_before = true;
    } else if (direction === 'up' && idx > 0) {
        target = scope_list[idx - 1];
        insert_before = true;
    } else if (direction === 'down' && idx < scope_list.length - 1) {
        target = scope_list[idx + 1];
        insert_before = false;
    } else if (direction === 'bottom' && idx < scope_list.length - 1) {
        target = scope_list[scope_list.length - 1];
        insert_before = false;
    }

    if (target && target !== mapping) {
        reorder_mapping_relative_to(mapping, target, insert_before, focus_selector);
    }
}

const USAGE_CLASS_ORDER = {
    'mouse': 0,
    'gamepad': 1,
    'keyboard': 2,
    'media': 3,
    'other': 4,
    'extra': 5,
};

function get_source_usage_category_rank(usage) {
    const label_table = usages['source_' + config['input_labels']];
    const def = (label_table && label_table[usage]) || usages['source'][usage] || usages['source_extra'][usage];
    if (def && def['class'] in USAGE_CLASS_ORDER) {
        return USAGE_CLASS_ORDER[def['class']];
    }
    return USAGE_CLASS_ORDER['extra'];
}

function natural_compare(a, b) {
    return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

function get_mapping_source_label(mapping) {
    return 'source_name' in mapping ? mapping['source_name'] : readable_usage_name(mapping['source_usage']);
}

function get_mapping_target_label(mapping) {
    return readable_target_usage_name(mapping['target_usage']);
}

function get_flags_rank(mapping) {
    return (mapping['sticky'] ? 1 : 0) | (mapping['tap'] ? 2 : 0) | (mapping['hold'] ? 4 : 0);
}

function get_primary_layer_num(mapping) {
    return mapping['layers'].length > 0 ? Math.min(...mapping['layers']) : 99;
}

function build_mapping_comparator(sort_key, sort_dir) {
    const dir = sort_dir === 'desc' ? -1 : 1;
    return (a, b) => {
        let cmp = 0;
        switch (sort_key) {
            case 'layer':
                cmp = get_primary_layer_num(a) - get_primary_layer_num(b);
                if (cmp === 0) cmp = layer_list_to_mask(a['layers']) - layer_list_to_mask(b['layers']);
                if (cmp === 0) cmp = natural_compare(get_mapping_source_label(a), get_mapping_source_label(b));
                if (cmp === 0) cmp = natural_compare(get_mapping_target_label(a), get_mapping_target_label(b));
                break;
            case 'input_name':
                cmp = natural_compare(get_mapping_source_label(a), get_mapping_source_label(b));
                if (cmp === 0) cmp = a['source_port'] - b['source_port'];
                if (cmp === 0) cmp = natural_compare(get_mapping_target_label(a), get_mapping_target_label(b));
                if (cmp === 0) cmp = get_primary_layer_num(a) - get_primary_layer_num(b);
                break;
            case 'input_category':
                cmp = get_source_usage_category_rank(a['source_usage']) - get_source_usage_category_rank(b['source_usage']);
                if (cmp === 0) cmp = natural_compare(get_mapping_source_label(a), get_mapping_source_label(b));
                if (cmp === 0) cmp = a['source_port'] - b['source_port'];
                if (cmp === 0) cmp = natural_compare(get_mapping_target_label(a), get_mapping_target_label(b));
                break;
            case 'output_name':
                cmp = natural_compare(get_mapping_target_label(a), get_mapping_target_label(b));
                if (cmp === 0) cmp = a['target_port'] - b['target_port'];
                if (cmp === 0) cmp = natural_compare(get_mapping_source_label(a), get_mapping_source_label(b));
                if (cmp === 0) cmp = get_primary_layer_num(a) - get_primary_layer_num(b);
                break;
            case 'port':
                cmp = a['source_port'] - b['source_port'];
                if (cmp === 0) cmp = a['target_port'] - b['target_port'];
                if (cmp === 0) cmp = natural_compare(get_mapping_source_label(a), get_mapping_source_label(b));
                if (cmp === 0) cmp = natural_compare(get_mapping_target_label(a), get_mapping_target_label(b));
                break;
            case 'flags':
                cmp = get_flags_rank(a) - get_flags_rank(b);
                if (cmp === 0) cmp = get_primary_layer_num(a) - get_primary_layer_num(b);
                if (cmp === 0) cmp = natural_compare(get_mapping_source_label(a), get_mapping_source_label(b));
                break;
        }
        return cmp * dir;
    };
}

function update_sort_controls_ui() {
    const sort_select = document.getElementById('mapping_sort_select');
    if (sort_select) {
        sort_select.value = ui_state.sort_key;
    }
    const dir_label = document.getElementById('mapping_sort_dir_label');
    if (dir_label) {
        dir_label.innerText = ui_state.sort_dir === 'desc' ? '↓ Desc' : '↑ Asc';
    }
    document.querySelectorAll('.col-sort-link').forEach((link) => {
        const chevron = link.querySelector('[data-col-chevron]');
        const col_key = chevron ? chevron.getAttribute('data-col-chevron') : null;
        const active = col_key && col_key === ui_state.sort_key;
        link.classList.toggle('is-sorted', Boolean(active));
        if (chevron) {
            chevron.innerText = active ? (ui_state.sort_dir === 'desc' ? '▼' : '▲') : '';
        }
    });
}

function apply_sort(sort_key, sort_dir) {
    ui_state.sort_key = sort_key;
    ui_state.sort_dir = sort_dir;
    const before = config['mappings'].slice();
    config['mappings'].sort(build_mapping_comparator(sort_key, sort_dir));
    const changed = before.some((item, idx) => item !== config['mappings'][idx]);
    if (changed) {
        mark_dirty();
    }
    update_sort_controls_ui();
    set_mappings_ui_state();
}

function column_header_sort_onclick(sort_key) {
    return (e) => {
        e.preventDefault();
        const next_dir = (ui_state.sort_key === sort_key && ui_state.sort_dir === 'asc') ? 'desc' : 'asc';
        apply_sort(sort_key, next_dir);
    };
}

function usage_search_onchange(element) {
    return () => {
        const query = element.value.toLowerCase().replaceAll(" ", "");
        const modal_element = element.closest('.modal');
        let exact_match = null;
        let last_match = null;
        let hits = 0;
        modal_element.querySelectorAll('.usage_button').forEach((usage_button) => {
            const label = usage_button.innerText.toLowerCase().replaceAll(" ", "");
            usage_button.classList.toggle('d-none', !label.includes(query));
            usage_button.removeAttribute('data-preferred-result');
            if (label.includes(query)) {
                hits++;
                last_match = usage_button;
            }
            if (label == query) {
                exact_match = usage_button;
            }
        });
        let have_preferred_result = false;
        if (exact_match) {
            exact_match.setAttribute('data-preferred-result', "1");
            have_preferred_result = true;
        } else {
            if (hits == 1) {
                last_match.setAttribute('data-preferred-result', "1");
                have_preferred_result = true;
            }
        }
        element.closest('div').querySelector('.have_preferred_result_checkmark').classList.toggle('d-none', !have_preferred_result);
    }
}