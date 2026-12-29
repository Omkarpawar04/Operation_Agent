import 'package:flutter/material.dart';

import '../theme/crm_theme.dart';

class CrmStatusBadge extends StatelessWidget {
  const CrmStatusBadge({
    super.key,
    required this.label,
    this.statusKey,
  });

  final String label;
  final String? statusKey;

  (Color bg, Color fg) _resolveColors() {
    final key = (statusKey ?? label).toUpperCase();
    if (key.contains('CONVERTED') ||
        key.contains('COMPLETED') ||
        key.contains('ANSWERED') ||
        key.contains('ACTIVE') ||
        key.contains('CONNECTED')) {
      return (CrmColors.successSoft, CrmColors.success);
    }
    if (key.contains('INTERESTED') ||
        key.contains('QUALIFIED') ||
        key.contains('NEW') ||
        key.contains('OPEN')) {
      return (CrmColors.infoSoft, CrmColors.royalBlue);
    }
    if (key.contains('FOLLOW') ||
        key.contains('PENDING') ||
        key.contains('CONTACTED') ||
        key.contains('BUSY') ||
        key.contains('RINGING')) {
      return (CrmColors.warningSoft, CrmColors.warning);
    }
    if (key.contains('LOST') ||
        key.contains('FAILED') ||
        key.contains('MISSED') ||
        key.contains('CANCELLED') ||
        key.contains('INACTIVE') ||
        key.contains('OVERDUE')) {
      return (CrmColors.errorSoft, CrmColors.error);
    }
    return (CrmColors.secondarySurface, CrmColors.secondaryText);
  }

  @override
  Widget build(BuildContext context) {
    final (bg, fg) = _resolveColors();
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(6),
      ),
      child: Text(
        label,
        style: TextStyle(
          color: fg,
          fontSize: 11,
          fontWeight: FontWeight.w600,
        ),
      ),
    );
  }
}

class CrmSectionCard extends StatelessWidget {
  const CrmSectionCard({
    super.key,
    required this.child,
    this.padding = const EdgeInsets.all(16),
    this.onTap,
  });

  final Widget child;
  final EdgeInsetsGeometry padding;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    return Container(
      decoration: BoxDecoration(
        color: CrmColors.surface,
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: CrmColors.border),
        boxShadow: const [
          BoxShadow(
            color: Color(0x0A0F172A),
            blurRadius: 8,
            offset: Offset(0, 2),
          ),
        ],
      ),
      child: Material(
        color: Colors.transparent,
        borderRadius: BorderRadius.circular(10),
        child: InkWell(
          borderRadius: BorderRadius.circular(10),
          onTap: onTap,
          child: Padding(padding: padding, child: child),
        ),
      ),
    );
  }
}

class CrmKpiCard extends StatefulWidget {
  const CrmKpiCard({
    super.key,
    required this.label,
    required this.value,
    required this.icon,
    this.subtitle,
    this.accentColor = CrmColors.royalBlue,
  });

  final String label;
  final String value;
  final IconData icon;
  final String? subtitle;
  final Color accentColor;

  @override
  State<CrmKpiCard> createState() => _CrmKpiCardState();
}

class _CrmKpiCardState extends State<CrmKpiCard> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    return MouseRegion(
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 150),
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(
          color: CrmColors.surface,
          borderRadius: BorderRadius.circular(10),
          border: Border.all(
            color: _hovered
                ? CrmColors.accentBlue.withValues(alpha: 0.6)
                : CrmColors.border,
          ),
          boxShadow: [
            BoxShadow(
              color:
                  _hovered ? const Color(0x142457D6) : const Color(0x080F172A),
              blurRadius: _hovered ? 12 : 6,
              offset: const Offset(0, 2),
            ),
          ],
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Expanded(
                  child: Text(
                    widget.label,
                    style: const TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w500,
                      color: CrmColors.secondaryText,
                    ),
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
                Container(
                  padding: const EdgeInsets.all(7),
                  decoration: BoxDecoration(
                    color: widget.accentColor.withValues(alpha: 0.1),
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: Icon(widget.icon, size: 16, color: widget.accentColor),
                ),
              ],
            ),
            const SizedBox(height: 10),
            Text(
              widget.value,
              style: const TextStyle(
                fontSize: 24,
                fontWeight: FontWeight.w700,
                color: CrmColors.primaryText,
                letterSpacing: -0.4,
              ),
            ),
            if (widget.subtitle != null) ...[
              const SizedBox(height: 4),
              Text(
                widget.subtitle!,
                style: const TextStyle(
                  fontSize: 11,
                  color: CrmColors.mutedText,
                ),
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
              ),
            ],
          ],
        ),
      ),
    );
  }
}

class CrmSkeletonList extends StatelessWidget {
  const CrmSkeletonList({super.key, this.itemCount = 5});

  final int itemCount;

  @override
  Widget build(BuildContext context) {
    return ListView.separated(
      padding: const EdgeInsets.all(16),
      itemCount: itemCount,
      separatorBuilder: (_, __) => const SizedBox(height: 12),
      itemBuilder: (_, __) => Container(
        height: 68,
        decoration: BoxDecoration(
          color: CrmColors.secondarySurface,
          borderRadius: BorderRadius.circular(10),
          border: Border.all(color: CrmColors.border),
        ),
      ),
    );
  }
}

class CrmEmptyState extends StatelessWidget {
  const CrmEmptyState({
    super.key,
    required this.icon,
    required this.title,
    this.subtitle,
    this.action,
  });

  final IconData icon;
  final String title;
  final String? subtitle;
  final Widget? action;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(32),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                color: CrmColors.secondarySurface,
                borderRadius: BorderRadius.circular(12),
              ),
              child: Icon(icon, size: 28, color: CrmColors.royalBlue),
            ),
            const SizedBox(height: 14),
            Text(
              title,
              style: Theme.of(context).textTheme.titleMedium,
              textAlign: TextAlign.center,
            ),
            if (subtitle != null) ...[
              const SizedBox(height: 6),
              Text(
                subtitle!,
                style: Theme.of(context).textTheme.bodySmall,
                textAlign: TextAlign.center,
              ),
            ],
            if (action != null) ...[
              const SizedBox(height: 16),
              action!,
            ],
          ],
        ),
      ),
    );
  }
}

Future<T?> showCrmAnimatedDialog<T>({
  required BuildContext context,
  required WidgetBuilder builder,
}) {
  return showGeneralDialog<T>(
    context: context,
    barrierDismissible: true,
    barrierLabel: 'Close dialog',
    barrierColor: const Color(0x660F172A),
    transitionDuration: const Duration(milliseconds: 180),
    pageBuilder: (ctx, _, __) => builder(ctx),
    transitionBuilder: (ctx, anim, _, child) {
      final curved = CurvedAnimation(parent: anim, curve: Curves.easeOutCubic);
      return FadeTransition(
        opacity: curved,
        child: ScaleTransition(
          scale: Tween<double>(begin: 0.96, end: 1.0).animate(curved),
          child: child,
        ),
      );
    },
  );
}
