import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';

enum CallLifecycleCapability {
  /// Native Android call-state listener is wired and permission is granted.
  supported,

  /// Native channel exists, but READ_PHONE_STATE permission has not been granted.
  permissionRequired,

  /// Platform or device does not expose reliable call-state events.
  /// Falls back to app lifecycle detection + manual agent confirmation.
  unsupported,
}

enum NativeCallState {
  idle,
  ringing,
  offhook,
  ended,
  unknown,
}

class CallLifecycleSnapshot {
  const CallLifecycleSnapshot({
    this.state = NativeCallState.unknown,
    this.startedAt,
    this.answeredAt,
    this.endedAt,
    this.usedReliableDetection = false,
  });

  final NativeCallState state;
  final DateTime? startedAt;
  final DateTime? answeredAt;
  final DateTime? endedAt;
  final bool usedReliableDetection;

  /// Returns duration ONLY when both [answeredAt] and [endedAt] were reliably
  /// reported by the OS. Never invents duration from app-resume timestamps.
  int? get reliableDurationSeconds {
    if (!usedReliableDetection || answeredAt == null || endedAt == null) {
      return null;
    }
    if (endedAt!.isBefore(answeredAt!)) {
      return null;
    }
    return endedAt!.difference(answeredAt!).inSeconds;
  }

  CallLifecycleSnapshot copyWith({
    NativeCallState? state,
    DateTime? startedAt,
    DateTime? answeredAt,
    DateTime? endedAt,
    bool? usedReliableDetection,
  }) {
    return CallLifecycleSnapshot(
      state: state ?? this.state,
      startedAt: startedAt ?? this.startedAt,
      answeredAt: answeredAt ?? this.answeredAt,
      endedAt: endedAt ?? this.endedAt,
      usedReliableDetection:
          usedReliableDetection ?? this.usedReliableDetection,
    );
  }
}

/// Optional Android native call-state bridge with honest fallback.
///
/// Android constraints:
/// - Opening `Intent.ACTION_DIAL` does NOT guarantee the user placed a call.
/// - `TelephonyCallback` (API 31+) / `PhoneStateListener` (API 21–30) require
///   explicit user consent for `READ_PHONE_STATE` and are NOT bundled by default
///   to avoid unnecessary permissions.
/// - On devices/platforms where the native channel is absent or denied, this
///   service reports [CallLifecycleCapability.unsupported] or
///   [CallLifecycleCapability.permissionRequired], and the app falls back to
///   `WidgetsBindingObserver` app-resume detection + manual agent confirmation.
class CallLifecycleService {
  CallLifecycleService();

  static const MethodChannel _methodChannel =
      MethodChannel('com.leadmanagement.crm/call_lifecycle');
  static const EventChannel _eventChannel =
      EventChannel('com.leadmanagement.crm/call_lifecycle_events');

  StreamSubscription<dynamic>? _eventSubscription;
  CallLifecycleSnapshot _snapshot = const CallLifecycleSnapshot();

  CallLifecycleSnapshot get currentSnapshot => _snapshot;

  Future<CallLifecycleCapability> checkCapability() async {
    if (kIsWeb || defaultTargetPlatform != TargetPlatform.android) {
      return CallLifecycleCapability.unsupported;
    }

    try {
      final result =
          await _methodChannel.invokeMethod<String>('checkCapability');
      switch (result) {
        case 'SUPPORTED':
          return CallLifecycleCapability.supported;
        case 'PERMISSION_REQUIRED':
          return CallLifecycleCapability.permissionRequired;
        default:
          return CallLifecycleCapability.unsupported;
      }
    } on MissingPluginException {
      return CallLifecycleCapability.unsupported;
    } on PlatformException {
      return CallLifecycleCapability.unsupported;
    }
  }

  /// Begins listening to native Android call-state transitions ONLY when
  /// supported and permitted. Never fabricates events on unsupported devices.
  Future<bool> startMonitoring({
    required ValueChanged<CallLifecycleSnapshot> onUpdate,
  }) async {
    await stopMonitoring();
    _snapshot = const CallLifecycleSnapshot();

    final capability = await checkCapability();
    if (capability != CallLifecycleCapability.supported) {
      return false;
    }

    try {
      await _methodChannel.invokeMethod<void>('startListening');
      _eventSubscription = _eventChannel.receiveBroadcastStream().listen(
        (dynamic rawEvent) {
          if (rawEvent is! Map) return;
          final stateStr = rawEvent['state'] as String?;
          final eventTimeMs = rawEvent['timestampMs'] as int?;
          final eventTime = eventTimeMs != null
              ? DateTime.fromMillisecondsSinceEpoch(eventTimeMs)
              : null;

          final mappedState = _mapState(stateStr);
          _snapshot = _applyEvent(_snapshot, mappedState, eventTime);
          onUpdate(_snapshot);
        },
        onError: (_) {
          // Graceful degradation to manual confirmation
        },
      );
      return true;
    } on MissingPluginException {
      return false;
    } on PlatformException {
      return false;
    }
  }

  Future<CallLifecycleSnapshot> stopMonitoring() async {
    await _eventSubscription?.cancel();
    _eventSubscription = null;

    if (!kIsWeb && defaultTargetPlatform == TargetPlatform.android) {
      try {
        await _methodChannel.invokeMethod<void>('stopListening');
      } on MissingPluginException {
        // Channel not registered on host project yet
      } on PlatformException {
        // Ignore cleanup errors
      }
    }

    final finalSnapshot = _snapshot;
    _snapshot = const CallLifecycleSnapshot();
    return finalSnapshot;
  }

  NativeCallState _mapState(String? raw) {
    switch (raw) {
      case 'RINGING':
        return NativeCallState.ringing;
      case 'OFFHOOK':
        return NativeCallState.offhook;
      case 'IDLE':
        return _snapshot.state == NativeCallState.offhook ||
                _snapshot.state == NativeCallState.ringing
            ? NativeCallState.ended
            : NativeCallState.idle;
      default:
        return NativeCallState.unknown;
    }
  }

  CallLifecycleSnapshot _applyEvent(
    CallLifecycleSnapshot current,
    NativeCallState nextState,
    DateTime? timestamp,
  ) {
    switch (nextState) {
      case NativeCallState.ringing:
        return current.copyWith(
          state: nextState,
          startedAt: current.startedAt ?? timestamp,
          usedReliableDetection: true,
        );
      case NativeCallState.offhook:
        return current.copyWith(
          state: nextState,
          startedAt: current.startedAt ?? timestamp,
          answeredAt: current.answeredAt ?? timestamp,
          usedReliableDetection: true,
        );
      case NativeCallState.ended:
        return current.copyWith(
          state: nextState,
          endedAt: timestamp,
          usedReliableDetection: true,
        );
      case NativeCallState.idle:
      case NativeCallState.unknown:
        return current.copyWith(state: nextState);
    }
  }
}
