import '../../calling/models/call_models.dart';

class WhatsAppConversationModel {
  const WhatsAppConversationModel({
    required this.id,
    required this.organizationId,
    required this.whatsappAccountId,
    required this.status,
    required this.optInStatus,
    required this.unreadCount,
    this.leadId,
    this.contactPhone,
    this.contactName,
    this.assignedToId,
    this.assignedToName,
    this.lastInboundMessageAt,
    this.lastMessageAt,
    this.lastMessagePreview,
    this.lead,
    this.accountPhoneNumber,
    this.accountStatus,
  });

  final String id;
  final String organizationId;
  final String whatsappAccountId;
  final String? leadId;
  final String? contactPhone;
  final String? contactName;
  final String? assignedToId;
  final String? assignedToName;
  final String status;
  final String optInStatus;
  final int unreadCount;
  final DateTime? lastInboundMessageAt;
  final DateTime? lastMessageAt;
  final String? lastMessagePreview;
  final LeadSummary? lead;
  final String? accountPhoneNumber;
  final String? accountStatus;

  String get displayTitle =>
      lead?.fullName ?? contactName ?? contactPhone ?? 'Unknown Contact';

  String? get displayPhone => lead?.phone ?? contactPhone;

  bool get isCustomerServiceWindowOpen {
    if (lastInboundMessageAt == null) return false;
    return DateTime.now().difference(lastInboundMessageAt!) <=
        const Duration(hours: 24);
  }

  factory WhatsAppConversationModel.fromJson(Map<String, dynamic> json) {
    final leadJson = json['lead'] as Map<String, dynamic>?;
    final assignedJson = json['assignedTo'] as Map<String, dynamic>?;
    final accountJson = json['whatsappAccount'] as Map<String, dynamic>?;

    return WhatsAppConversationModel(
      id: json['id'] as String? ?? '',
      organizationId: json['organizationId'] as String? ?? '',
      whatsappAccountId: json['whatsappAccountId'] as String? ?? '',
      leadId: json['leadId'] as String?,
      contactPhone: json['contactPhone'] as String?,
      contactName: json['contactName'] as String?,
      assignedToId: json['assignedToId'] as String?,
      assignedToName: assignedJson?['fullName'] as String?,
      status: json['status'] as String? ?? 'OPEN',
      optInStatus: json['optInStatus'] as String? ?? 'UNKNOWN',
      unreadCount: (json['unreadCount'] as num?)?.toInt() ?? 0,
      lastInboundMessageAt: json['lastInboundMessageAt'] != null
          ? DateTime.tryParse(json['lastInboundMessageAt'] as String)
          : null,
      lastMessageAt: json['lastMessageAt'] != null
          ? DateTime.tryParse(json['lastMessageAt'] as String)
          : null,
      lastMessagePreview: json['lastMessagePreview'] as String?,
      lead: leadJson != null ? LeadSummary.fromJson(leadJson) : null,
      accountPhoneNumber: accountJson?['phoneNumber'] as String?,
      accountStatus: accountJson?['status'] as String?,
    );
  }
}

class WhatsAppMessageModel {
  const WhatsAppMessageModel({
    required this.id,
    required this.conversationId,
    required this.direction,
    required this.messageType,
    required this.status,
    this.whatsappMessageId,
    this.clientMessageId,
    this.content,
    this.senderName,
    this.sentAt,
    this.deliveredAt,
    this.readAt,
    this.failedAt,
    this.errorMessage,
    this.createdAt,
  });

  final String id;
  final String conversationId;
  final String direction;
  final String messageType;
  final String status;
  final String? whatsappMessageId;
  final String? clientMessageId;
  final String? content;
  final String? senderName;
  final DateTime? sentAt;
  final DateTime? deliveredAt;
  final DateTime? readAt;
  final DateTime? failedAt;
  final String? errorMessage;
  final DateTime? createdAt;

  bool get isOutbound => direction == 'OUTBOUND';
  bool get isFailed => status == 'FAILED';
  bool get isPending => status == 'PENDING';

  factory WhatsAppMessageModel.fromJson(Map<String, dynamic> json) {
    final senderJson = json['sender'] as Map<String, dynamic>?;
    return WhatsAppMessageModel(
      id: json['id'] as String? ?? '',
      conversationId: json['conversationId'] as String? ?? '',
      direction: json['direction'] as String? ?? 'OUTBOUND',
      messageType: json['messageType'] as String? ?? 'TEXT',
      status: json['status'] as String? ?? 'PENDING',
      whatsappMessageId: json['whatsappMessageId'] as String?,
      clientMessageId: json['clientMessageId'] as String?,
      content: json['content'] as String?,
      senderName: senderJson?['fullName'] as String?,
      sentAt: json['sentAt'] != null
          ? DateTime.tryParse(json['sentAt'] as String)
          : null,
      deliveredAt: json['deliveredAt'] != null
          ? DateTime.tryParse(json['deliveredAt'] as String)
          : null,
      readAt: json['readAt'] != null
          ? DateTime.tryParse(json['readAt'] as String)
          : null,
      failedAt: json['failedAt'] != null
          ? DateTime.tryParse(json['failedAt'] as String)
          : null,
      errorMessage: json['errorMessage'] as String?,
      createdAt: json['createdAt'] != null
          ? DateTime.tryParse(json['createdAt'] as String)
          : null,
    );
  }
}

class WhatsAppTemplateModel {
  const WhatsAppTemplateModel({
    required this.id,
    required this.whatsappAccountId,
    required this.templateName,
    required this.language,
    required this.category,
    required this.approvalStatus,
    required this.components,
  });

  final String id;
  final String whatsappAccountId;
  final String templateName;
  final String language;
  final String category;
  final String approvalStatus;
  final List<dynamic> components;

  String get bodyText {
    for (final comp in components) {
      if (comp is Map &&
          comp['type']?.toString().toUpperCase() == 'BODY' &&
          comp['text'] != null) {
        return comp['text'].toString();
      }
    }
    return '';
  }

  int get bodyParameterCount {
    final matches = RegExp(r'\{\{(\d+)\}\}').allMatches(bodyText);
    var maxIdx = 0;
    for (final m in matches) {
      final idx = int.tryParse(m.group(1) ?? '0') ?? 0;
      if (idx > maxIdx) maxIdx = idx;
    }
    return maxIdx;
  }

  factory WhatsAppTemplateModel.fromJson(Map<String, dynamic> json) {
    return WhatsAppTemplateModel(
      id: json['id'] as String? ?? '',
      whatsappAccountId: json['whatsappAccountId'] as String? ?? '',
      templateName: json['templateName'] as String? ?? '',
      language: json['language'] as String? ?? 'en',
      category: json['category'] as String? ?? 'UTILITY',
      approvalStatus: json['approvalStatus'] as String? ?? 'PENDING',
      components: json['components'] as List<dynamic>? ?? const [],
    );
  }
}
