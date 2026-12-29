import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:url_launcher/url_launcher.dart';

class PhoneValidationResult {
  const PhoneValidationResult._({
    required this.isValid,
    this.normalizedNumber,
    this.errorMessage,
  });

  const PhoneValidationResult.valid(String normalized)
      : this._(isValid: true, normalizedNumber: normalized);

  const PhoneValidationResult.invalid(String message)
      : this._(isValid: false, errorMessage: message);

  final bool isValid;
  final String? normalizedNumber;
  final String? errorMessage;
}

enum SimCallLaunchStatus {
  launched,
  invalidNumber,
  unsupportedPlatform,
  dialerUnavailable,
  platformError,
}

class SimCallLaunchResult {
  const SimCallLaunchResult({
    required this.status,
    required this.message,
    this.normalizedNumber,
  });

  final SimCallLaunchStatus status;
  final String message;
  final String? normalizedNumber;

  bool get didLaunch => status == SimCallLaunchStatus.launched;
}

/// Reusable SIM-based calling helper.
///
/// Uses the native phone dialer (`tel:` URI / Android `Intent.ACTION_DIAL`) so:
/// - No cloud telephony vendor (Exotel/Twilio/Plivo/Knowlarity) is required.
/// - On multi-SIM Android devices, the OS dialer lets the user choose a SIM.
/// - No dangerous permissions (CALL_PHONE, READ_CALL_LOG, RECORD_AUDIO) are needed.
/// - Opening the dialer never marks a call as COMPLETED in the CRM; agents
///   explicitly record the call outcome after returning to the app.
class SimCallService {
  SimCallService();

  static final RegExp _allowedChars = RegExp(r'^\+?[\d\s().-]+$');

  /// Validates and normalizes phone numbers consistently with the backend.
  /// Supports international numbers (7–15 digits) and preserves leading `+`.
  static PhoneValidationResult validateAndNormalizePhone(String rawPhone) {
    final trimmed = rawPhone.trim();

    if (trimmed.isEmpty) {
      return const PhoneValidationResult.invalid('Phone number is required.');
    }

    if (!_allowedChars.hasMatch(trimmed)) {
      return const PhoneValidationResult.invalid(
        'Phone number contains invalid characters.',
      );
    }

    final plusMatches = '+'.allMatches(trimmed).length;
    if (plusMatches > 1 || (plusMatches == 1 && !trimmed.startsWith('+'))) {
      return const PhoneValidationResult.invalid(
        'Phone number format is invalid.',
      );
    }

    var hasPlus = trimmed.startsWith('+');
    var digits = trimmed.replaceAll(RegExp(r'\D'), '');

    if (!hasPlus &&
        digits.startsWith('00') &&
        digits.length >= 9 &&
        digits.length <= 17) {
      hasPlus = true;
      digits = digits.substring(2);
    }

    if (digits.length < 7 || digits.length > 15) {
      return const PhoneValidationResult.invalid(
        'Phone number must contain between 7 and 15 digits.',
      );
    }

    final normalized = hasPlus ? '+$digits' : digits;
    return PhoneValidationResult.valid(normalized);
  }

  /// True only on Android and iOS where native phone dialer intents exist.
  bool get supportsNativeDialer {
    if (kIsWeb) return false;
    return defaultTargetPlatform == TargetPlatform.android ||
        defaultTargetPlatform == TargetPlatform.iOS;
  }

  /// Validates [rawPhone] and opens the device's native dialer with the number prefilled.
  /// On Web/Desktop, returns [SimCallLaunchStatus.unsupportedPlatform] so the UI
  /// can offer a copy-phone-number action instead of pretending to place a call.
  Future<SimCallLaunchResult> openNativeDialer(String rawPhone) async {
    final validation = validateAndNormalizePhone(rawPhone);
    if (!validation.isValid || validation.normalizedNumber == null) {
      return SimCallLaunchResult(
        status: SimCallLaunchStatus.invalidNumber,
        message: validation.errorMessage ?? 'Invalid phone number.',
      );
    }

    final normalized = validation.normalizedNumber!;

    if (!supportsNativeDialer) {
      return SimCallLaunchResult(
        status: SimCallLaunchStatus.unsupportedPlatform,
        normalizedNumber: normalized,
        message:
            'SIM calling is only supported on Android and iOS devices. You can copy the number instead.',
      );
    }

    final dialUri = Uri(scheme: 'tel', path: normalized);

    try {
      final canOpen = await canLaunchUrl(dialUri);
      if (!canOpen) {
        return SimCallLaunchResult(
          status: SimCallLaunchStatus.dialerUnavailable,
          normalizedNumber: normalized,
          message: 'No phone dialer app is available on this device.',
        );
      }

      final launched = await launchUrl(
        dialUri,
        mode: LaunchMode.externalApplication,
      );

      if (!launched) {
        return SimCallLaunchResult(
          status: SimCallLaunchStatus.dialerUnavailable,
          normalizedNumber: normalized,
          message: 'Could not open the phone dialer.',
        );
      }

      return SimCallLaunchResult(
        status: SimCallLaunchStatus.launched,
        normalizedNumber: normalized,
        message: 'Native phone dialer opened.',
      );
    } on PlatformException catch (error) {
      return SimCallLaunchResult(
        status: SimCallLaunchStatus.platformError,
        normalizedNumber: normalized,
        message: error.message ?? 'Unable to open the phone dialer.',
      );
    } catch (error) {
      return SimCallLaunchResult(
        status: SimCallLaunchStatus.platformError,
        normalizedNumber: normalized,
        message: 'Unable to open the phone dialer: $error',
      );
    }
  }
}

/// Design contract for OPTIONAL future Android call-log sync.
///
/// Important platform & policy constraints:
/// - `READ_CALL_LOG` is restricted on modern Android and by Google Play policy.
/// - Never request call-log permissions silently or make them mandatory.
/// - Only match normalized phone numbers against existing CRM leads; never
///   import unrelated personal call history.
/// - When denied or unsupported, manual outcome tracking remains the fallback.
abstract class OptionalCallLogSyncAdapter {
  Future<bool> hasPermission();
  Future<bool> requestPermissionWithRationale();
  Future<void> syncEligibleLeadCalls();
}
