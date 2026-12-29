class WhatsAppAccountModel {
  const WhatsAppAccountModel({
    required this.id,
    required this.organizationId,
    required this.phoneNumber,
    required this.phoneNumberId,
    required this.businessAccountId,
    required this.status,
    required this.hasAccessToken,
    required this.hasWebhookVerifyToken,
    this.displayName,
    this.lastVerifiedAt,
    this.verificationError,
    this.lastWebhookAt,
    this.createdAt,
    this.updatedAt,
  });

  final String id;
  final String organizationId;
  final String phoneNumber;
  final String phoneNumberId;
  final String businessAccountId;
  final String? displayName;
  final String status;
  final bool hasAccessToken;
  final bool hasWebhookVerifyToken;
  final DateTime? lastVerifiedAt;
  final String? verificationError;
  final DateTime? lastWebhookAt;
  final DateTime? createdAt;
  final DateTime? updatedAt;

  String get statusLabel {
    switch (status) {
      case 'ACTIVE':
        return 'Connected';
      case 'PENDING_VERIFICATION':
        return 'Pending Verification';
      case 'DISCONNECTED':
        return 'Disconnected';
      case 'INACTIVE':
        return 'Inactive';
      default:
        return status;
    }
  }

  factory WhatsAppAccountModel.fromJson(Map<String, dynamic> json) {
    return WhatsAppAccountModel(
      id: json['id'] as String? ?? '',
      organizationId: json['organizationId'] as String? ?? '',
      phoneNumber: json['phoneNumber'] as String? ?? '',
      phoneNumberId: json['phoneNumberId'] as String? ?? '',
      businessAccountId: json['businessAccountId'] as String? ?? '',
      displayName: json['displayName'] as String?,
      status: json['status'] as String? ?? 'PENDING_VERIFICATION',
      hasAccessToken: json['hasAccessToken'] as bool? ?? false,
      hasWebhookVerifyToken: json['hasWebhookVerifyToken'] as bool? ?? false,
      lastVerifiedAt: json['lastVerifiedAt'] != null
          ? DateTime.tryParse(json['lastVerifiedAt'] as String)
          : null,
      verificationError: json['verificationError'] as String?,
      lastWebhookAt: json['lastWebhookAt'] != null
          ? DateTime.tryParse(json['lastWebhookAt'] as String)
          : null,
      createdAt: json['createdAt'] != null
          ? DateTime.tryParse(json['createdAt'] as String)
          : null,
      updatedAt: json['updatedAt'] != null
          ? DateTime.tryParse(json['updatedAt'] as String)
          : null,
    );
  }
}
