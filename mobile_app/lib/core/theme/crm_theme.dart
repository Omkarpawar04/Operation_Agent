import 'package:flutter/material.dart';

class CrmColors {
  CrmColors._();

  // Primary Royal Blue
  static const Color royalBlue = Color(0xFF2457D6);
  static const Color deepBlue = Color(0xFF173B91);
  static const Color accentBlue = Color(0xFF4F7DF3);

  // Backgrounds & Surfaces
  static const Color background = Color(0xFFF6F8FC);
  static const Color surface = Color(0xFFFFFFFF);
  static const Color secondarySurface = Color(0xFFEFF3FA);

  // Text
  static const Color primaryText = Color(0xFF172033);
  static const Color secondaryText = Color(0xFF667085);
  static const Color mutedText = Color(0xFF98A2B3);

  // Borders
  static const Color border = Color(0xFFE5EAF2);

  // Semantic Status
  static const Color success = Color(0xFF16A36A);
  static const Color successSoft = Color(0xFFECFDF3);
  static const Color warning = Color(0xFFE9A23B);
  static const Color warningSoft = Color(0xFFFFFAEB);
  static const Color error = Color(0xFFDC4C4C);
  static const Color errorSoft = Color(0xFFFEF2F2);
  static const Color infoSoft = Color(0xFFEEF4FF);
}

class CrmSpacing {
  CrmSpacing._();

  static const double xs = 4;
  static const double sm = 8;
  static const double md = 12;
  static const double lg = 16;
  static const double xl = 24;
  static const double xxl = 32;
}

class CrmTheme {
  CrmTheme._();

  static ThemeData get lightTheme {
    const colorScheme = ColorScheme(
      brightness: Brightness.light,
      primary: CrmColors.royalBlue,
      onPrimary: Colors.white,
      primaryContainer: CrmColors.infoSoft,
      onPrimaryContainer: CrmColors.deepBlue,
      secondary: CrmColors.accentBlue,
      onSecondary: Colors.white,
      secondaryContainer: CrmColors.secondarySurface,
      onSecondaryContainer: CrmColors.primaryText,
      tertiary: CrmColors.success,
      onTertiary: Colors.white,
      error: CrmColors.error,
      onError: Colors.white,
      errorContainer: CrmColors.errorSoft,
      onErrorContainer: CrmColors.error,
      surface: CrmColors.surface,
      onSurface: CrmColors.primaryText,
      onSurfaceVariant: CrmColors.secondaryText,
      outline: CrmColors.border,
      outlineVariant: CrmColors.border,
      surfaceContainerLowest: CrmColors.surface,
      surfaceContainerLow: CrmColors.background,
      surfaceContainer: CrmColors.secondarySurface,
      surfaceContainerHigh: CrmColors.secondarySurface,
      surfaceContainerHighest: CrmColors.border,
    );

    return ThemeData(
      useMaterial3: true,
      colorScheme: colorScheme,
      scaffoldBackgroundColor: CrmColors.background,
      appBarTheme: const AppBarTheme(
        backgroundColor: CrmColors.surface,
        foregroundColor: CrmColors.primaryText,
        elevation: 0,
        scrolledUnderElevation: 0,
        surfaceTintColor: Colors.transparent,
        centerTitle: false,
        titleTextStyle: TextStyle(
          color: CrmColors.primaryText,
          fontSize: 18,
          fontWeight: FontWeight.w600,
          letterSpacing: -0.2,
        ),
        shape: Border(bottom: BorderSide(color: CrmColors.border)),
      ),
      cardTheme: CardThemeData(
        color: CrmColors.surface,
        elevation: 0,
        surfaceTintColor: Colors.transparent,
        margin: EdgeInsets.zero,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(10),
          side: const BorderSide(color: CrmColors.border),
        ),
      ),
      dividerTheme: const DividerThemeData(
        color: CrmColors.border,
        thickness: 1,
        space: 1,
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: CrmColors.surface,
        contentPadding:
            const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
        labelStyle:
            const TextStyle(color: CrmColors.secondaryText, fontSize: 13),
        hintStyle: const TextStyle(color: CrmColors.mutedText, fontSize: 13),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(8),
          borderSide: const BorderSide(color: CrmColors.border),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(8),
          borderSide: const BorderSide(color: CrmColors.border),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(8),
          borderSide: const BorderSide(color: CrmColors.royalBlue, width: 1.5),
        ),
        errorBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(8),
          borderSide: const BorderSide(color: CrmColors.error),
        ),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          backgroundColor: CrmColors.royalBlue,
          foregroundColor: Colors.white,
          minimumSize: const Size(0, 40),
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
          textStyle: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13),
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          backgroundColor: CrmColors.surface,
          foregroundColor: CrmColors.primaryText,
          minimumSize: const Size(0, 40),
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
          side: const BorderSide(color: CrmColors.border),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
          textStyle: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13),
        ),
      ),
      textButtonTheme: TextButtonThemeData(
        style: TextButton.styleFrom(
          foregroundColor: CrmColors.royalBlue,
          textStyle: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13),
        ),
      ),
      chipTheme: ChipThemeData(
        backgroundColor: CrmColors.surface,
        selectedColor: CrmColors.infoSoft,
        side: const BorderSide(color: CrmColors.border),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
        labelStyle: const TextStyle(
            fontSize: 12,
            fontWeight: FontWeight.w500,
            color: CrmColors.primaryText),
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
      ),
      dialogTheme: DialogThemeData(
        backgroundColor: CrmColors.surface,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(12),
          side: const BorderSide(color: CrmColors.border),
        ),
      ),
      navigationBarTheme: NavigationBarThemeData(
        backgroundColor: CrmColors.surface,
        indicatorColor: CrmColors.infoSoft,
        labelTextStyle: WidgetStateProperty.resolveWith((states) {
          final selected = states.contains(WidgetState.selected);
          return TextStyle(
            fontSize: 11,
            fontWeight: selected ? FontWeight.w600 : FontWeight.w500,
            color: selected ? CrmColors.royalBlue : CrmColors.secondaryText,
          );
        }),
        iconTheme: WidgetStateProperty.resolveWith((states) {
          final selected = states.contains(WidgetState.selected);
          return IconThemeData(
            color: selected ? CrmColors.royalBlue : CrmColors.secondaryText,
            size: 20,
          );
        }),
      ),
      textTheme: const TextTheme(
        headlineSmall: TextStyle(
          fontSize: 22,
          fontWeight: FontWeight.w700,
          color: CrmColors.primaryText,
          letterSpacing: -0.3,
        ),
        titleLarge: TextStyle(
          fontSize: 18,
          fontWeight: FontWeight.w600,
          color: CrmColors.primaryText,
          letterSpacing: -0.2,
        ),
        titleMedium: TextStyle(
          fontSize: 15,
          fontWeight: FontWeight.w600,
          color: CrmColors.primaryText,
        ),
        bodyMedium: TextStyle(
          fontSize: 14,
          color: CrmColors.primaryText,
          height: 1.4,
        ),
        bodySmall: TextStyle(
          fontSize: 12,
          color: CrmColors.secondaryText,
          height: 1.35,
        ),
        labelSmall: TextStyle(
          fontSize: 11,
          color: CrmColors.mutedText,
          fontWeight: FontWeight.w500,
        ),
      ),
    );
  }
}
