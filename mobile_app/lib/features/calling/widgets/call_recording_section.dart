import 'dart:async';

import 'package:audioplayers/audioplayers.dart';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;

import '../../../core/services/api_client.dart';
import '../models/call_models.dart';
import '../services/calling_api_service.dart';

/// Authenticated audio player for an uploaded call recording.
/// Fetches audio bytes using the `Authorization: Bearer` header (never exposes
/// permanent public URLs or JWTs in query strings) and supports play/pause/seek.
class CallRecordingPlayer extends StatefulWidget {
  const CallRecordingPlayer({
    super.key,
    required this.streamUrl,
    required this.authHeaders,
    required this.fileName,
    this.mimeType,
    this.initialDurationSeconds,
    this.localFilePath,
    this.localBytes,
  });

  final String? streamUrl;
  final Map<String, String> authHeaders;
  final String fileName;
  final String? mimeType;
  final int? initialDurationSeconds;
  final String? localFilePath;
  final Uint8List? localBytes;

  @override
  State<CallRecordingPlayer> createState() => _CallRecordingPlayerState();
}

class _CallRecordingPlayerState extends State<CallRecordingPlayer> {
  final AudioPlayer _player = AudioPlayer();
  StreamSubscription<PlayerState>? _stateSub;
  StreamSubscription<Duration>? _durationSub;
  StreamSubscription<Duration>? _positionSub;

  PlayerState _playerState = PlayerState.stopped;
  Duration _duration = Duration.zero;
  Duration _position = Duration.zero;
  Uint8List? _cachedRemoteBytes;
  bool _isLoadingAudio = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    if (widget.initialDurationSeconds != null &&
        widget.initialDurationSeconds! > 0) {
      _duration = Duration(seconds: widget.initialDurationSeconds!);
    }
    _stateSub = _player.onPlayerStateChanged.listen((state) {
      if (mounted) setState(() => _playerState = state);
    });
    _durationSub = _player.onDurationChanged.listen((duration) {
      if (mounted) setState(() => _duration = duration);
    });
    _positionSub = _player.onPositionChanged.listen((position) {
      if (mounted) setState(() => _position = position);
    });
  }

  @override
  void didUpdateWidget(covariant CallRecordingPlayer oldWidget) {
    super.didUpdateWidget(oldWidget);
    // Invalidate cached audio bytes whenever a recording is replaced or changed
    if (oldWidget.streamUrl != widget.streamUrl ||
        oldWidget.fileName != widget.fileName ||
        oldWidget.initialDurationSeconds != widget.initialDurationSeconds ||
        oldWidget.localFilePath != widget.localFilePath ||
        oldWidget.localBytes != widget.localBytes) {
      _cachedRemoteBytes = null;
      _position = Duration.zero;
      _duration = widget.initialDurationSeconds != null &&
              widget.initialDurationSeconds! > 0
          ? Duration(seconds: widget.initialDurationSeconds!)
          : Duration.zero;
      _error = null;
      _player.stop();
    }
  }

  @override
  void dispose() {
    _stateSub?.cancel();
    _durationSub?.cancel();
    _positionSub?.cancel();
    _player.dispose();
    super.dispose();
  }

  String _formatDuration(Duration duration) {
    final totalSeconds = duration.inSeconds;
    final minutes = (totalSeconds ~/ 60).toString().padLeft(2, '0');
    final seconds = (totalSeconds % 60).toString().padLeft(2, '0');
    return '$minutes:$seconds';
  }

  Future<void> _togglePlayPause() async {
    setState(() => _error = null);

    try {
      if (_playerState == PlayerState.playing) {
        await _player.pause();
        return;
      }

      if (_playerState == PlayerState.paused) {
        await _player.resume();
        return;
      }

      if (widget.localBytes != null && kIsWeb) {
        await _player.play(
          BytesSource(widget.localBytes!, mimeType: widget.mimeType),
        );
      } else if (widget.localFilePath != null &&
          widget.localFilePath!.isNotEmpty) {
        await _player.play(DeviceFileSource(widget.localFilePath!));
      } else if (widget.streamUrl != null && widget.streamUrl!.isNotEmpty) {
        if (_cachedRemoteBytes == null) {
          setState(() => _isLoadingAudio = true);
          final response = await http
              .get(
                Uri.parse(widget.streamUrl!),
                headers: widget.authHeaders,
              )
              .timeout(const Duration(seconds: 60));
          if (!mounted) return;
          setState(() => _isLoadingAudio = false);

          if (response.statusCode != 200) {
            setState(
              () => _error =
                  'Unable to load recording (HTTP ${response.statusCode}).',
            );
            return;
          }
          _cachedRemoteBytes = response.bodyBytes;
        }

        await _player.play(
          BytesSource(_cachedRemoteBytes!, mimeType: widget.mimeType),
        );
      } else {
        setState(() => _error = 'Audio source is unavailable.');
      }
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _isLoadingAudio = false;
        _error = 'Unable to play recording: $error';
      });
    }
  }

  Future<void> _seekTo(double valueMs) async {
    try {
      await _player.seek(Duration(milliseconds: valueMs.round()));
    } catch (_) {
      // Ignore transient seek errors
    }
  }

  @override
  Widget build(BuildContext context) {
    final maxMs = _duration.inMilliseconds > 0
        ? _duration.inMilliseconds.toDouble()
        : 1.0;
    final currentMs =
        _position.inMilliseconds.clamp(0, maxMs.round()).toDouble();
    final isPlaying = _playerState == PlayerState.playing;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            IconButton.filledTonal(
              onPressed: _isLoadingAudio ? null : _togglePlayPause,
              tooltip: isPlaying ? 'Pause' : 'Play',
              icon: _isLoadingAudio
                  ? const SizedBox(
                      width: 18,
                      height: 18,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    )
                  : Icon(isPlaying ? Icons.pause : Icons.play_arrow),
            ),
            Expanded(
              child: Slider(
                value: currentMs,
                min: 0,
                max: maxMs,
                onChanged: _duration.inMilliseconds > 0 ? _seekTo : null,
              ),
            ),
            Text(
              '${_formatDuration(_position)} / ${_formatDuration(_duration)}',
              style: Theme.of(context).textTheme.bodySmall,
            ),
          ],
        ),
        if (_error != null)
          Padding(
            padding: const EdgeInsets.only(top: 4),
            child: Text(
              _error!,
              style: TextStyle(
                color: Theme.of(context).colorScheme.error,
                fontSize: 12,
              ),
            ),
          ),
      ],
    );
  }
}

/// Full recording attachment, preview, upload (with progress & retry),
/// playback, and authorized deletion section for the Call Details screen.
class CallRecordingSection extends StatefulWidget {
  const CallRecordingSection({
    super.key,
    required this.call,
    required this.callingApi,
    required this.onRecordingChanged,
  });

  final CallRecord call;
  final CallingApiService callingApi;
  final ValueChanged<CallRecordingMetadata?> onRecordingChanged;

  @override
  State<CallRecordingSection> createState() => _CallRecordingSectionState();
}

class _CallRecordingSectionState extends State<CallRecordingSection> {
  CallRecordingMetadata? _uploadedRecording;
  PlatformFile? _selectedFile;
  CallRecordingConsentStatus _consentStatus =
      CallRecordingConsentStatus.unknown;
  final _consentNotesController = TextEditingController();

  bool _isUploading = false;
  bool _uploadFailed = false;
  bool _isDeleting = false;
  double _uploadProgress = 0;
  String? _statusMessage;

  @override
  void initState() {
    super.initState();
    _uploadedRecording = widget.call.recording;
  }

  @override
  void dispose() {
    _consentNotesController.dispose();
    super.dispose();
  }

  Future<void> _pickAudioFile() async {
    setState(() {
      _statusMessage = null;
      _uploadFailed = false;
    });

    try {
      // Uses Android Storage Access Framework — zero broad storage permissions required
      final result = await FilePicker.platform.pickFiles(
        type: FileType.audio,
        allowMultiple: false,
        withData: kIsWeb,
      );

      if (result == null || result.files.isEmpty) {
        return;
      }

      setState(() {
        _selectedFile = result.files.first;
        _uploadProgress = 0;
        _statusMessage = null;
      });
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _statusMessage = 'Could not select audio file: $error';
      });
    }
  }

  Future<void> _uploadSelectedFile() async {
    final file = _selectedFile;
    if (file == null || _isUploading) return;

    setState(() {
      _isUploading = true;
      _uploadFailed = false;
      _uploadProgress = 0;
      _statusMessage = 'Uploading recording...';
    });

    try {
      final metadata = await widget.callingApi.uploadCallRecording(
        callId: widget.call.id,
        fileName: file.name,
        filePath: file.path,
        bytes: file.bytes,
        source: CallRecordingSource.userUpload,
        consentStatus: _consentStatus,
        consentNotes: _consentNotesController.text.trim(),
        onProgress: (progress) {
          if (mounted) setState(() => _uploadProgress = progress);
        },
      );

      if (!mounted) return;
      setState(() {
        _uploadedRecording = metadata;
        _selectedFile = null;
        _isUploading = false;
        _uploadFailed = false;
        _uploadProgress = 1;
        _statusMessage = 'Recording uploaded.';
      });
      widget.onRecordingChanged(metadata);
    } on ApiException catch (error) {
      if (!mounted) return;
      setState(() {
        _isUploading = false;
        _uploadFailed = true;
        _statusMessage = error.message;
      });
    }
  }

  Future<void> _confirmAndDelete() async {
    if (_uploadedRecording == null || _isDeleting) return;

    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('Delete Call Recording?'),
        content: const Text(
          'This permanently removes the recording file from the CRM. An audit log entry will be kept.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(dialogContext).pop(false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.of(dialogContext).pop(true),
            child: const Text('Delete'),
          ),
        ],
      ),
    );

    if (confirmed != true || !mounted) return;

    setState(() {
      _isDeleting = true;
      _statusMessage = null;
    });

    try {
      await widget.callingApi.deleteCallRecording(widget.call.id);
      if (!mounted) return;
      setState(() {
        _uploadedRecording = null;
        _isDeleting = false;
        _statusMessage = 'Recording deleted.';
      });
      widget.onRecordingChanged(null);
    } on ApiException catch (error) {
      if (!mounted) return;
      setState(() {
        _isDeleting = false;
        _statusMessage = error.message;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);

    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text('Call Recording', style: theme.textTheme.titleMedium),
            const SizedBox(height: 6),
            Text(
              'Attach only recordings captured legally with participant awareness. '
              'The app never records silently or reads the system recording folder.',
              style: theme.textTheme.bodySmall?.copyWith(
                color: theme.colorScheme.onSurfaceVariant,
              ),
            ),
            const SizedBox(height: 12),
            if (_uploadedRecording != null) ...[
              Text(
                _uploadedRecording!.fileName,
                style: theme.textTheme.bodyMedium
                    ?.copyWith(fontWeight: FontWeight.w600),
              ),
              const SizedBox(height: 2),
              Text(
                '${_uploadedRecording!.formattedSize} · ${_uploadedRecording!.source.label} · ${_uploadedRecording!.consentStatus.label}',
                style: theme.textTheme.bodySmall,
              ),
              const SizedBox(height: 8),
              CallRecordingPlayer(
                key: ValueKey(
                  '${_uploadedRecording!.id}_${_uploadedRecording!.fileName}_${_uploadedRecording!.fileSize}',
                ),
                streamUrl:
                    widget.callingApi.buildRecordingStreamUrl(widget.call.id),
                authHeaders: widget.callingApi.recordingAuthHeaders,
                fileName: _uploadedRecording!.fileName,
                mimeType: _uploadedRecording!.mimeType,
                initialDurationSeconds: _uploadedRecording!.duration,
              ),
              const SizedBox(height: 8),
              Row(
                children: [
                  OutlinedButton.icon(
                    onPressed: _isUploading ? null : _pickAudioFile,
                    icon: const Icon(Icons.swap_horiz),
                    label: const Text('Replace'),
                  ),
                  const SizedBox(width: 8),
                  TextButton.icon(
                    onPressed: _isDeleting ? null : _confirmAndDelete,
                    icon: const Icon(Icons.delete_outline),
                    label: Text(_isDeleting ? 'Deleting...' : 'Delete'),
                  ),
                ],
              ),
            ],
            if (_uploadedRecording == null && _selectedFile == null)
              OutlinedButton.icon(
                onPressed: _pickAudioFile,
                icon: const Icon(Icons.attach_file),
                label: const Text('Attach Recording'),
              ),
            if (_selectedFile != null) ...[
              const Divider(height: 24),
              Text(
                'Selected: ${_selectedFile!.name}',
                style: theme.textTheme.bodyMedium
                    ?.copyWith(fontWeight: FontWeight.w600),
              ),
              const SizedBox(height: 8),
              CallRecordingPlayer(
                streamUrl: null,
                authHeaders: const {},
                fileName: _selectedFile!.name,
                localFilePath: _selectedFile!.path,
                localBytes: _selectedFile!.bytes,
              ),
              const SizedBox(height: 8),
              DropdownButtonFormField<CallRecordingConsentStatus>(
                initialValue: _consentStatus,
                decoration: const InputDecoration(
                  labelText: 'Participant Consent Status',
                  border: OutlineInputBorder(),
                ),
                items: CallRecordingConsentStatus.values
                    .map(
                      (status) => DropdownMenuItem(
                        value: status,
                        child: Text(status.label),
                      ),
                    )
                    .toList(),
                onChanged: (value) {
                  if (value != null) setState(() => _consentStatus = value);
                },
              ),
              const SizedBox(height: 8),
              TextField(
                controller: _consentNotesController,
                decoration: const InputDecoration(
                  labelText: 'Consent Notes (optional)',
                  border: OutlineInputBorder(),
                ),
              ),
              if (_isUploading) ...[
                const SizedBox(height: 12),
                LinearProgressIndicator(value: _uploadProgress),
                const SizedBox(height: 4),
                Text(
                  '${(_uploadProgress * 100).round()}% uploaded',
                  style: theme.textTheme.bodySmall,
                ),
              ],
              const SizedBox(height: 12),
              Row(
                children: [
                  Expanded(
                    child: FilledButton.icon(
                      onPressed: _isUploading ? null : _uploadSelectedFile,
                      icon: Icon(_uploadFailed ? Icons.refresh : Icons.upload),
                      label: Text(
                        _uploadFailed ? 'Retry Upload' : 'Upload Recording',
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  TextButton(
                    onPressed: _isUploading
                        ? null
                        : () => setState(() {
                              _selectedFile = null;
                              _uploadFailed = false;
                              _statusMessage = null;
                            }),
                    child: const Text('Clear'),
                  ),
                ],
              ),
            ],
            if (_statusMessage != null) ...[
              const SizedBox(height: 8),
              Text(
                _statusMessage!,
                style: theme.textTheme.bodySmall?.copyWith(
                  color: _uploadFailed
                      ? theme.colorScheme.error
                      : theme.colorScheme.onSurfaceVariant,
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
