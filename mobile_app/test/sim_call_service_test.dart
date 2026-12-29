import 'package:flutter_test/flutter_test.dart';
import 'package:lead_management_crm_mobile/core/services/call_lifecycle_service.dart';
import 'package:lead_management_crm_mobile/core/services/sim_call_service.dart';

void main() {
  group('SimCallService.validateAndNormalizePhone', () {
    test('normalizes valid Indian and international numbers', () {
      expect(
        SimCallService.validateAndNormalizePhone('+91 98765-43210')
            .normalizedNumber,
        '+919876543210',
      );
      expect(
        SimCallService.validateAndNormalizePhone('0091 98765 43210')
            .normalizedNumber,
        '+919876543210',
      );
      expect(
        SimCallService.validateAndNormalizePhone('(555) 123-4567')
            .normalizedNumber,
        '5551234567',
      );
      expect(
        SimCallService.validateAndNormalizePhone('+44 20 7946 0958')
            .normalizedNumber,
        '+442079460958',
      );
    });

    test('rejects invalid phone numbers', () {
      expect(SimCallService.validateAndNormalizePhone('').isValid, false);
      expect(SimCallService.validateAndNormalizePhone('   ').isValid, false);
      expect(SimCallService.validateAndNormalizePhone('abc123').isValid, false);
      expect(SimCallService.validateAndNormalizePhone('12345').isValid, false);
      expect(
        SimCallService.validateAndNormalizePhone('1234567890123456').isValid,
        false,
      );
    });
  });

  group('CallLifecycleSnapshot.reliableDurationSeconds', () {
    test('returns null unless reliable detection captured answeredAt and endedAt', () {
      final now = DateTime.now();
      expect(const CallLifecycleSnapshot().reliableDurationSeconds, isNull);
      expect(
        CallLifecycleSnapshot(
          answeredAt: now,
          endedAt: now.add(const Duration(seconds: 42)),
          usedReliableDetection: false,
        ).reliableDurationSeconds,
        isNull,
      );
      expect(
        CallLifecycleSnapshot(
          answeredAt: now,
          endedAt: now.add(const Duration(seconds: 42)),
          usedReliableDetection: true,
        ).reliableDurationSeconds,
        42,
      );
    });
  });
}
