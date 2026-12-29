import 'package:shared_preferences/shared_preferences.dart';

enum DeviceSimPreference {
  askEveryTime('ASK_EVERY_TIME', 'Ask before each call'),
  deviceDefault('DEVICE_DEFAULT', 'Use device default SIM'),
  preferredSim('PREFERRED_SIM', 'Preferred SIM (advisory only)');

  const DeviceSimPreference(this.key, this.label);
  final String key;
  final String label;

  static DeviceSimPreference fromKey(String? value) {
    return DeviceSimPreference.values.firstWhere(
      (e) => e.key == value,
      orElse: () => DeviceSimPreference.askEveryTime,
    );
  }
}

class DeviceSimPreferenceState {
  const DeviceSimPreferenceState({
    required this.mode,
    this.preferredSimLabel,
  });

  final DeviceSimPreference mode;
  final String? preferredSimLabel;
}

/// Device-local SIM selection preference stored strictly on the phone.
///
/// Important Android limitation:
/// - Opening the native dialer (`Intent.ACTION_DIAL`) never silently changes
///   the OS default SIM and cannot force a specific SIM slot on every device.
/// - Preferences are kept on-device rather than synced to the server.
class DeviceSimPreferencesStore {
  DeviceSimPreferencesStore();

  static const String _modeKey = 'crm_device_sim_mode_v1';
  static const String _labelKey = 'crm_device_sim_label_v1';

  Future<DeviceSimPreferenceState> load() async {
    final prefs = await SharedPreferences.getInstance();
    return DeviceSimPreferenceState(
      mode: DeviceSimPreference.fromKey(prefs.getString(_modeKey)),
      preferredSimLabel: prefs.getString(_labelKey),
    );
  }

  Future<void> save(DeviceSimPreferenceState state) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_modeKey, state.mode.key);
    if (state.preferredSimLabel != null &&
        state.preferredSimLabel!.trim().isNotEmpty) {
      await prefs.setString(_labelKey, state.preferredSimLabel!.trim());
    } else {
      await prefs.remove(_labelKey);
    }
  }
}
