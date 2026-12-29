
import XLSX from "xlsx";
import path from "path";
import fs from "fs/promises";
import { z } from "zod";
import prisma from "../../config/database.js";


const MAX_ROWS = 20000;
const PREVIEW_LIMIT = 10;
const VALIDATION_PREVIEW_LIMIT = 20;
const ERROR_INSERT_BATCH_SIZE = 500;
const ERROR_EXPORT_BATCH_SIZE = 1000;
const LEAD_INSERT_BATCH_SIZE = 200;
const MAX_EXECUTION_RETRIES = 2;
const ALLOWED_EXTENSIONS = [".csv", ".xlsx", ".xls"];
const UPLOAD_DIRECTORY = path.resolve(process.cwd(), "uploads", "lead-imports");

export const ERROR_REPORT_FORMATS = ["xlsx", "csv"];

const ERROR_REPORT_HEADERS = [
  "Row Number",
  "Full Name",
  "Phone",
  "Email",
  "Company",
  "Designation",
  "Error Type",
  "Error Reason",
];

const ERROR_REPORT_COL_WIDTHS = [
  { wch: 12 }, // Row Number
  { wch: 24 }, // Full Name
  { wch: 18 }, // Phone
  { wch: 28 }, // Email
  { wch: 24 }, // Company
  { wch: 20 }, // Designation
  { wch: 14 }, // Error Type
  { wch: 50 }, // Error Reason
];

export const LEAD_SOURCES = [
  "WEBSITE",
  "FACEBOOK",
  "INSTAGRAM",
  "GOOGLE",
  "WHATSAPP",
  "PHONE_CALL",
  "REFERRAL",
  "WALK_IN",
  "OTHER",
];

export const LEAD_STATUSES = [
  "NEW",
  "CONTACTED",
  "INTERESTED",
  "QUALIFIED",
  "CONVERTED",
  "LOST",
];

export const IMPORT_STATUSES = [
  "PENDING",
  "PROCESSING",
  "COMPLETED",
  "PARTIALLY_COMPLETED",
  "FAILED",
];

const LEAD_SOURCE_SET = new Set(LEAD_SOURCES);
const LEAD_STATUS_SET = new Set(LEAD_STATUSES);
const emailValidator = z.string().email();
const PHONE_ALLOWED_CHARS_REGEX = /^\+?[\d\s().-]+$/;

export const SUPPORTED_CRM_FIELDS = [
  "fullName",
  "email",
  "phone",
  "alternatePhone",
  "company",
  "designation",
  "source",
  "status",
  "notes",
];

export const REQUIRED_CRM_FIELDS = ["fullName", "phone"];

const createServiceError = (message, statusCode = 400, code = "BAD_REQUEST") => {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  return error;
};

const normalizeHeader = (header) => {
  return String(header || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
};

const columnAliases = {
  fullName: ["fullname", "name", "leadname", "customername", "contactname"],
  email: ["email", "emailaddress", "mail"],
  phone: ["phone", "phonenumber", "mobile", "mobilenumber", "contactnumber"],
  alternatePhone: ["alternatephone", "secondaryphone", "altphone"],
  company: ["company", "companyname", "business"],
  designation: ["designation", "jobtitle", "position"],
  source: ["source", "leadsource", "enquiryfrom"],
  status: ["status", "leadstatus"],
  notes: ["notes", "description", "remarks", "comments"],
};

const detectColumnMapping = (headers) => {
  const mapping = {};

  for (const [field, aliases] of Object.entries(columnAliases)) {
    const matchedHeader = headers.find((header) =>
      aliases.includes(normalizeHeader(header))
    );

    if (matchedHeader) {
      mapping[field] = matchedHeader;
    }
  }

  return mapping;
};

const parseSpreadsheetPreview = (filePath, originalName) => {
  try {
    const extension = path.extname(originalName).toLowerCase();

    if (!ALLOWED_EXTENSIONS.includes(extension)) {
      throw createServiceError("Unsupported file format.", 400, "UNSUPPORTED_FORMAT");
    }

    const workbook = XLSX.readFile(filePath, {
      cellDates: true,
      sheetRows: MAX_ROWS + 2,
    });

    const firstSheetName = workbook.SheetNames[0];

    if (!firstSheetName) {
      throw createServiceError(
        "The uploaded file does not contain a worksheet.",
        400,
        "EMPTY_WORKBOOK"
      );
    }

    const worksheet = workbook.Sheets[firstSheetName];

    const rows = XLSX.utils.sheet_to_json(worksheet, {
      defval: "",
      raw: false,
    });

    if (rows.length === 0) {
      throw createServiceError("The uploaded file is empty.", 400, "EMPTY_FILE");
    }

    if (rows.length > MAX_ROWS) {
      throw createServiceError(
        `Maximum ${MAX_ROWS} data rows are allowed per import.`,
        400,
        "MAX_ROWS_EXCEEDED"
      );
    }

    const headers = Object.keys(rows[0]);

    if (headers.length === 0) {
      throw createServiceError(
        "No columns were found in the uploaded file.",
        400,
        "NO_COLUMNS"
      );
    }

    const mapping = detectColumnMapping(headers);

    return {
      fileName: originalName,
      fileType: extension.replace(".", ""),
      totalRows: rows.length,
      headers,
      suggestedMapping: mapping,
      previewRows: rows.slice(0, PREVIEW_LIMIT),
      requiredFieldsFound: {
        fullName: Boolean(mapping.fullName),
        phone: Boolean(mapping.phone),
      },
    };
  } catch (error) {
    if (
      error.statusCode ||
      error.message.includes("Maximum") ||
      error.message.includes("empty") ||
      error.message.includes("worksheet") ||
      error.message.includes("columns") ||
      error.message.includes("format")
    ) {
      throw error;
    }

    throw createServiceError(
      "Unable to read this file. Please check the file format and contents.",
      400,
      "FILE_READ_ERROR"
    );
  }
};

export const previewLeadFile = async (file) => {
  if (!file || !file.path) {
    throw createServiceError(
      "Please upload a CSV or Excel file.",
      400,
      "FILE_REQUIRED"
    );
  }

  return parseSpreadsheetPreview(file.path, file.originalname);
};

const resolveAndVerifyImportFile = async (importRecord) => {
  if (!importRecord.filePath) {
    throw createServiceError(
      "The uploaded file for this import is no longer available.",
      404,
      "FILE_NOT_FOUND"
    );
  }

  const resolvedFilePath = path.resolve(importRecord.filePath);
  const uploadRootPrefix = `${UPLOAD_DIRECTORY}${path.sep}`;

  if (!resolvedFilePath.startsWith(uploadRootPrefix)) {
    throw createServiceError(
      "The uploaded file for this import could not be found or is inaccessible.",
      404,
      "FILE_NOT_FOUND"
    );
  }

  const storedExtension = path.extname(resolvedFilePath).toLowerCase();
  const fileNameExtension = path.extname(importRecord.fileName).toLowerCase();

  if (
    !ALLOWED_EXTENSIONS.includes(storedExtension) ||
    !ALLOWED_EXTENSIONS.includes(fileNameExtension)
  ) {
    throw createServiceError(
      "Unsupported file format.",
      400,
      "UNSUPPORTED_FORMAT"
    );
  }

  try {
    await fs.access(resolvedFilePath);
  } catch {
    throw createServiceError(
      "The uploaded file for this import could not be found or is inaccessible.",
      404,
      "FILE_NOT_FOUND"
    );
  }

  return resolvedFilePath;
};

export const getImportPreview = async (importId, user) => {
  if (!importId || !user?.organizationId) {
    throw createServiceError(
      "Import ID and authenticated organization are required.",
      400,
      "BAD_REQUEST"
    );
  }

  const importRecord = await prisma.leadImport.findFirst({
    where: {
      id: importId,
      organizationId: user.organizationId,
    },
    select: {
      id: true,
      fileName: true,
      fileType: true,
      filePath: true,
      status: true,
      totalRows: true,
      columnMapping: true,
    },
  });

  if (!importRecord) {
    throw createServiceError(
      "Lead import record not found.",
      404,
      "IMPORT_NOT_FOUND"
    );
  }

  const resolvedFilePath = await resolveAndVerifyImportFile(importRecord);

  const preview = parseSpreadsheetPreview(
    resolvedFilePath,
    importRecord.fileName
  );

  return {
    importId: importRecord.id,
    fileName: importRecord.fileName,
    fileType: preview.fileType,
    status: importRecord.status,
    totalRows: preview.totalRows,
    headers: preview.headers,
    suggestedMapping: preview.suggestedMapping,
    columnMapping: importRecord.columnMapping ?? null,
    requiredFieldsFound: preview.requiredFieldsFound,
    previewRows: preview.previewRows,
  };
};

export const readSpreadsheetHeaders = async (filePath) => {
  if (!filePath) {
    throw createServiceError(
      "The uploaded file for this import is no longer available.",
      404,
      "FILE_NOT_FOUND"
    );
  }

  try {
    await fs.access(filePath);
  } catch {
    throw createServiceError(
      "The uploaded file for this import could not be found or is inaccessible.",
      404,
      "FILE_NOT_FOUND"
    );
  }

  try {
    const workbook = XLSX.readFile(filePath, {
      cellDates: true,
      sheetRows: 2,
    });

    const firstSheetName = workbook.SheetNames[0];

    if (!firstSheetName) {
      throw createServiceError(
        "The uploaded file does not contain a worksheet.",
        400,
        "EMPTY_WORKBOOK"
      );
    }

    const worksheet = workbook.Sheets[firstSheetName];
    const rows = XLSX.utils.sheet_to_json(worksheet, {
      defval: "",
      raw: false,
    });

    if (rows.length === 0) {
      throw createServiceError(
        "The uploaded file is empty.",
        400,
        "EMPTY_FILE"
      );
    }

    const headers = Object.keys(rows[0]);

    if (headers.length === 0) {
      throw createServiceError(
        "No columns were found in the uploaded file.",
        400,
        "NO_COLUMNS"
      );
    }

    return headers;
  } catch (error) {
    if (error.statusCode) {
      throw error;
    }

    throw createServiceError(
      "Unable to read this file. Please check the file format and contents.",
      400,
      "FILE_READ_ERROR"
    );
  }
};

export const validateColumnMapping = (columnMapping, headers) => {
  if (
    !columnMapping ||
    typeof columnMapping !== "object" ||
    Array.isArray(columnMapping)
  ) {
    throw createServiceError(
      "columnMapping must be a JSON object mapping CRM fields to spreadsheet headers.",
      400,
      "INVALID_MAPPING"
    );
  }

  if (!Array.isArray(headers) || headers.length === 0) {
    throw createServiceError(
      "No spreadsheet headers are available for validation.",
      400,
      "NO_COLUMNS"
    );
  }

  const headerSet = new Set(headers);
  const supportedFieldSet = new Set(SUPPORTED_CRM_FIELDS);
  const usedHeaders = new Map();
  const validatedMapping = {};

  for (const [crmField, sourceHeader] of Object.entries(columnMapping)) {
    if (!supportedFieldSet.has(crmField)) {
      throw createServiceError(
        `Unsupported CRM field "${crmField}". Supported fields are: ${SUPPORTED_CRM_FIELDS.join(", ")}.`,
        400,
        "UNSUPPORTED_FIELD"
      );
    }

    if (typeof sourceHeader !== "string" || sourceHeader.trim() === "") {
      throw createServiceError(
        `Mapped spreadsheet header for "${crmField}" must be a non-empty string.`,
        400,
        "INVALID_HEADER"
      );
    }

    if (!headerSet.has(sourceHeader)) {
      throw createServiceError(
        `Spreadsheet header "${sourceHeader}" mapped to "${crmField}" does not exist in the uploaded file.`,
        400,
        "HEADER_NOT_FOUND"
      );
    }

    if (usedHeaders.has(sourceHeader)) {
      const existingField = usedHeaders.get(sourceHeader);
      throw createServiceError(
        `Duplicate mapping detected: spreadsheet header "${sourceHeader}" cannot be mapped to both "${existingField}" and "${crmField}".`,
        400,
        "DUPLICATE_MAPPING"
      );
    }

    usedHeaders.set(sourceHeader, crmField);
    validatedMapping[crmField] = sourceHeader;
  }

  const missingRequiredFields = REQUIRED_CRM_FIELDS.filter(
    (field) => !validatedMapping[field]
  );

  if (missingRequiredFields.length > 0) {
    throw createServiceError(
      `Missing required CRM field mapping(s): ${missingRequiredFields.join(", ")}.`,
      400,
      "MISSING_REQUIRED_FIELDS"
    );
  }

  return validatedMapping;
};

export const persistColumnMapping = async (
  importId,
  organizationId,
  columnMapping
) => {
  if (!importId || !organizationId) {
    throw createServiceError(
      "Import ID and organization ID are required.",
      400,
      "BAD_REQUEST"
    );
  }

  const importRecord = await prisma.leadImport.findFirst({
    where: {
      id: importId,
      organizationId,
    },
  });

  if (!importRecord) {
    throw createServiceError(
      "Lead import record not found.",
      404,
      "IMPORT_NOT_FOUND"
    );
  }

  if (importRecord.status !== "PENDING") {
    throw createServiceError(
      "Column mapping cannot be modified after the import has started or completed.",
      409,
      "IMPORT_ALREADY_STARTED"
    );
  }

  const resolvedFilePath = await resolveAndVerifyImportFile(importRecord);
  const headers = await readSpreadsheetHeaders(resolvedFilePath);
  const validatedMapping = validateColumnMapping(columnMapping, headers);

  try {
    return await prisma.leadImport.update({
      where: {
        id: importRecord.id,
        organizationId,
        status: "PENDING",
      },
      data: {
        columnMapping: validatedMapping,
        validatedAt: null,
      },
      select: {
        id: true,
        fileName: true,
        fileType: true,
        totalRows: true,
        status: true,
        columnMapping: true,
        updatedAt: true,
      },
    });
  } catch (error) {
    if (error.code === "P2025") {
      throw createServiceError(
        "Column mapping cannot be modified after the import has started or completed.",
        409,
        "IMPORT_ALREADY_STARTED"
      );
    }

    throw error;
  }
};

export const saveColumnMapping = async (importId, columnMapping, user) => {
  const updatedImport = await persistColumnMapping(
    importId,
    user?.organizationId,
    columnMapping
  );

  return {
    importId: updatedImport.id,
    status: updatedImport.status,
    columnMapping: updatedImport.columnMapping,
  };
};

export const normalizePhone = (rawValue) => {
  const trimmed = String(rawValue ?? "").trim();

  if (!trimmed) {
    return {
      valid: false,
      normalized: null,
      comparisonKey: null,
      error: "Phone number is required.",
    };
  }

  if (!PHONE_ALLOWED_CHARS_REGEX.test(trimmed)) {
    return {
      valid: false,
      normalized: null,
      comparisonKey: null,
      error: "Phone number contains invalid characters.",
    };
  }

  const plusCount = (trimmed.match(/\+/g) || []).length;
  if (plusCount > 1 || (plusCount === 1 && !trimmed.startsWith("+"))) {
    return {
      valid: false,
      normalized: null,
      comparisonKey: null,
      error: "Phone number format is invalid.",
    };
  }

  let hasPlus = trimmed.startsWith("+");
  let digits = trimmed.replace(/\D/g, "");

  // Treat international dialing prefix 00 as '+' when length allows
  if (!hasPlus && digits.startsWith("00") && digits.length >= 9 && digits.length <= 17) {
    hasPlus = true;
    digits = digits.slice(2);
  }

  if (digits.length < 7 || digits.length > 15) {
    return {
      valid: false,
      normalized: null,
      comparisonKey: null,
      error: "Phone number must contain between 7 and 15 digits.",
    };
  }

  const normalized = hasPlus ? `+${digits}` : digits;

  return {
    valid: true,
    normalized,
    comparisonKey: digits,
    error: null,
  };
};

const normalizeEnumInput = (rawValue) => {
  return String(rawValue ?? "")
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, "_");
};

export const readSpreadsheetRowsForValidation = (filePath, originalName) => {
  try {
    const extension = path.extname(originalName).toLowerCase();

    if (!ALLOWED_EXTENSIONS.includes(extension)) {
      throw createServiceError("Unsupported file format.", 400, "UNSUPPORTED_FORMAT");
    }

    const workbook = XLSX.readFile(filePath, {
      cellDates: true,
      sheetRows: MAX_ROWS + 2,
    });

    const firstSheetName = workbook.SheetNames[0];

    if (!firstSheetName) {
      throw createServiceError(
        "The uploaded file does not contain a worksheet.",
        400,
        "EMPTY_WORKBOOK"
      );
    }

    const worksheet = workbook.Sheets[firstSheetName];
    const ref = worksheet["!ref"];
    const headerRowNumber = ref ? XLSX.utils.decode_range(ref).s.r + 1 : 1;

    const rows = XLSX.utils.sheet_to_json(worksheet, {
      defval: "",
      raw: false,
      blankrows: true,
    });

    if (rows.length === 0) {
      throw createServiceError("The uploaded file is empty.", 400, "EMPTY_FILE");
    }

    if (rows.length > MAX_ROWS) {
      throw createServiceError(
        `Maximum ${MAX_ROWS} data rows are allowed per import.`,
        400,
        "MAX_ROWS_EXCEEDED"
      );
    }

    const headers = Object.keys(rows[0]);

    if (headers.length === 0) {
      throw createServiceError(
        "No columns were found in the uploaded file.",
        400,
        "NO_COLUMNS"
      );
    }

    return {
      headers,
      rows: rows.map((rowData, index) => ({
        rowNumber: headerRowNumber + 1 + index,
        rowData,
      })),
    };
  } catch (error) {
    if (error.statusCode) {
      throw error;
    }

    throw createServiceError(
      "Unable to read this file. Please check the file format and contents.",
      400,
      "FILE_READ_ERROR"
    );
  }
};

export const validateLeadRow = (rowData, columnMapping) => {
  const isBlankRow = Object.values(rowData).every(
    (value) => String(value ?? "").trim() === ""
  );

  if (isBlankRow) {
    return {
      classification: "EMPTY",
      errors: [],
      normalizedData: null,
      phoneComparisonKey: null,
    };
  }

  const getRawField = (crmField) => {
    const header = columnMapping[crmField];
    if (!header) return "";
    return String(rowData[header] ?? "");
  };

  const errors = [];

  // fullName (required)
  const fullName = getRawField("fullName").trim();
  if (!fullName) {
    errors.push("Full name is required.");
  }

  // phone (required)
  const phoneResult = normalizePhone(getRawField("phone"));
  if (!phoneResult.valid) {
    errors.push(phoneResult.error);
  }

  // email (optional)
  const rawEmail = getRawField("email").trim();
  let email = null;
  if (rawEmail) {
    const normalizedEmail = rawEmail.toLowerCase();
    if (!emailValidator.safeParse(normalizedEmail).success) {
      errors.push("Email address is invalid.");
    } else {
      email = normalizedEmail;
    }
  }

  // alternatePhone (optional)
  const rawAlternatePhone = getRawField("alternatePhone").trim();
  let alternatePhone = null;
  if (rawAlternatePhone) {
    const altPhoneResult = normalizePhone(rawAlternatePhone);
    if (!altPhoneResult.valid) {
      errors.push(
        altPhoneResult.error.replace("Phone number", "Alternate phone number")
      );
    } else {
      alternatePhone = altPhoneResult.normalized;
    }
  }

  // company (optional)
  const company = getRawField("company").trim() || null;

  // designation (optional)
  const designation = getRawField("designation").trim() || null;

  // source (optional, default OTHER)
  const rawSource = getRawField("source").trim();
  let source = "OTHER";
  if (rawSource) {
    const candidateSource = normalizeEnumInput(rawSource);
    if (!LEAD_SOURCE_SET.has(candidateSource)) {
      errors.push(
        `Invalid lead source "${rawSource}". Allowed values: ${LEAD_SOURCES.join(", ")}.`
      );
    } else {
      source = candidateSource;
    }
  }

  // status (optional, default NEW)
  const rawStatus = getRawField("status").trim();
  let status = "NEW";
  if (rawStatus) {
    const candidateStatus = normalizeEnumInput(rawStatus);
    if (!LEAD_STATUS_SET.has(candidateStatus)) {
      errors.push(
        `Invalid lead status "${rawStatus}". Allowed values: ${LEAD_STATUSES.join(", ")}.`
      );
    } else {
      status = candidateStatus;
    }
  }

  // notes (optional)
  const notes = getRawField("notes").trim() || null;

  if (errors.length > 0) {
    return {
      classification: "INVALID",
      errors,
      normalizedData: null,
      phoneComparisonKey: null,
    };
  }

  return {
    classification: "VALID",
    errors: [],
    normalizedData: {
      fullName,
      phone: phoneResult.normalized,
      email,
      alternatePhone,
      company,
      designation,
      source,
      status,
      notes,
    },
    phoneComparisonKey: phoneResult.comparisonKey,
  };
};

const buildExistingPhoneKeySet = async (organizationId) => {
  const existingLeads = await prisma.lead.findMany({
    where: { organizationId },
    select: { phone: true },
  });

  const phoneKeys = new Set();

  for (const lead of existingLeads) {
    const result = normalizePhone(lead.phone);
    if (result.valid && result.comparisonKey) {
      phoneKeys.add(result.comparisonKey);
    } else {
      const fallbackDigits = String(lead.phone ?? "").replace(/\D/g, "");
      if (fallbackDigits) {
        phoneKeys.add(fallbackDigits);
      }
    }
  }

  return phoneKeys;
};

export const validateLeadImport = async (importId, user) => {
  if (!importId || !user?.organizationId) {
    throw createServiceError(
      "Import ID and authenticated organization are required.",
      400,
      "BAD_REQUEST"
    );
  }

  const importRecord = await prisma.leadImport.findFirst({
    where: {
      id: importId,
      organizationId: user.organizationId,
    },
    select: {
      id: true,
      fileName: true,
      fileType: true,
      filePath: true,
      status: true,
      columnMapping: true,
    },
  });

  if (!importRecord) {
    throw createServiceError(
      "Lead import record not found.",
      404,
      "IMPORT_NOT_FOUND"
    );
  }

  if (importRecord.status !== "PENDING") {
    throw createServiceError(
      "This import is currently being processed or has already completed.",
      409,
      "IMPORT_NOT_PENDING"
    );
  }

  if (!importRecord.columnMapping) {
    throw createServiceError(
      "Please save a valid column mapping before validating this import.",
      400,
      "MAPPING_REQUIRED"
    );
  }

  // Acquire transient lock atomically using existing PENDING -> PROCESSING status
  const lockResult = await prisma.leadImport.updateMany({
    where: {
      id: importRecord.id,
      organizationId: user.organizationId,
      status: "PENDING",
    },
    data: {
      status: "PROCESSING",
    },
  });

  if (lockResult.count === 0) {
    throw createServiceError(
      "This import is currently being processed or has already completed.",
      409,
      "IMPORT_NOT_PENDING"
    );
  }

  let lockReleased = false;

  try {
    const resolvedFilePath = await resolveAndVerifyImportFile(importRecord);
    const { headers, rows } = readSpreadsheetRowsForValidation(
      resolvedFilePath,
      importRecord.fileName
    );
    const validatedMapping = validateColumnMapping(
      importRecord.columnMapping,
      headers
    );

    const existingPhoneKeys = await buildExistingPhoneKeySet(
      user.organizationId
    );
    const filePhoneRows = new Map();

    let validRows = 0;
    let duplicateRows = 0;
    let failedRows = 0;
    let emptyRows = 0;

    const validationPreview = [];
    const errorRecords = [];

    for (const { rowNumber, rowData } of rows) {
      const rowResult = validateLeadRow(rowData, validatedMapping);
      let classification = rowResult.classification;
      let errors = rowResult.errors;

      if (classification === "VALID") {
        const phoneKey = rowResult.phoneComparisonKey;

        if (existingPhoneKeys.has(phoneKey)) {
          classification = "DUPLICATE";
          errors = [
            "Duplicate phone number: already exists in the CRM for this organization.",
          ];
        } else if (filePhoneRows.has(phoneKey)) {
          classification = "DUPLICATE";
          errors = [
            `Duplicate phone number: already appears in row ${filePhoneRows.get(phoneKey)} of this file.`,
          ];
        } else {
          filePhoneRows.set(phoneKey, rowNumber);
        }
      }

      if (classification === "VALID") validRows += 1;
      else if (classification === "DUPLICATE") duplicateRows += 1;
      else if (classification === "INVALID") failedRows += 1;
      else if (classification === "EMPTY") emptyRows += 1;

      if (validationPreview.length < VALIDATION_PREVIEW_LIMIT) {
        validationPreview.push({
          rowNumber,
          classification,
          errors,
        });
      }

      if (classification === "INVALID" || classification === "DUPLICATE") {
        errorRecords.push({
          importId: importRecord.id,
          rowNumber,
          rowData,
          errorMessage: errors.join(" | "),
        });
      }
    }

    const totalRows = validRows + duplicateRows + failedRows + emptyRows;

    await prisma.$transaction(async (tx) => {
      await tx.leadImportError.deleteMany({
        where: { importId: importRecord.id },
      });

      for (let i = 0; i < errorRecords.length; i += ERROR_INSERT_BATCH_SIZE) {
        await tx.leadImportError.createMany({
          data: errorRecords.slice(i, i + ERROR_INSERT_BATCH_SIZE),
        });
      }

      await tx.leadImport.update({
        where: {
          id: importRecord.id,
          organizationId: user.organizationId,
        },
        data: {
          totalRows,
          importedRows: 0,
          duplicateRows,
          failedRows,
          validatedAt: new Date(),
          status: "PENDING",
        },
      });
    });

    lockReleased = true;

    return {
      importId: importRecord.id,
      status: "PENDING",
      summary: {
        totalRows,
        validRows,
        duplicateRows,
        failedRows,
        emptyRows,
      },
      columnMapping: validatedMapping,
      validationPreview,
      previewLimit: VALIDATION_PREVIEW_LIMIT,
      errorRowsSaved: errorRecords.length,
    };
  } finally {
    if (!lockReleased) {
      await prisma.leadImport
        .updateMany({
          where: {
            id: importRecord.id,
            organizationId: user.organizationId,
            status: "PROCESSING",
          },
          data: {
            status: "PENDING",
          },
        })
        .catch((releaseError) => {
          console.error(
            "Failed to release import validation lock:",
            releaseError.message
          );
        });
    }
  }
};

const buildPhoneKeySetFromLeads = (existingLeads) => {
  const phoneKeys = new Set();

  for (const lead of existingLeads) {
    const result = normalizePhone(lead.phone);
    if (result.valid && result.comparisonKey) {
      phoneKeys.add(result.comparisonKey);
    } else {
      const fallbackDigits = String(lead.phone ?? "").replace(/\D/g, "");
      if (fallbackDigits) {
        phoneKeys.add(fallbackDigits);
      }
    }
  }

  return phoneKeys;
};

const classifyAndPrepareRows = (rows, validatedMapping) => {
  const filePhoneRows = new Map();
  const validCandidates = [];
  const staticErrors = [];
  let duplicateRows = 0;
  let failedRows = 0;
  let emptyRows = 0;

  for (const { rowNumber, rowData } of rows) {
    const rowResult = validateLeadRow(rowData, validatedMapping);

    if (rowResult.classification === "EMPTY") {
      emptyRows += 1;
      continue;
    }

    if (rowResult.classification === "INVALID") {
      failedRows += 1;
      staticErrors.push({
        rowNumber,
        rowData,
        errorMessage: rowResult.errors.join(" | "),
      });
      continue;
    }

    const phoneKey = rowResult.phoneComparisonKey;

    if (filePhoneRows.has(phoneKey)) {
      duplicateRows += 1;
      staticErrors.push({
        rowNumber,
        rowData,
        errorMessage: `Duplicate phone number: already appears in row ${filePhoneRows.get(phoneKey)} of this file.`,
      });
      continue;
    }

    filePhoneRows.set(phoneKey, rowNumber);
    validCandidates.push({
      rowNumber,
      rowData,
      phoneComparisonKey: phoneKey,
      normalizedData: rowResult.normalizedData,
    });
  }

  return {
    validCandidates,
    staticErrors,
    duplicateRows,
    failedRows,
    emptyRows,
  };
};

export const executeLeadImport = async (importId, user) => {
  if (!importId || !user?.organizationId) {
    throw createServiceError(
      "Import ID and authenticated organization are required.",
      400,
      "BAD_REQUEST"
    );
  }

  const importRecord = await prisma.leadImport.findFirst({
    where: {
      id: importId,
      organizationId: user.organizationId,
    },
    select: {
      id: true,
      fileName: true,
      fileType: true,
      filePath: true,
      status: true,
      columnMapping: true,
      validatedAt: true,
    },
  });

  if (!importRecord) {
    throw createServiceError(
      "Lead import record not found.",
      404,
      "IMPORT_NOT_FOUND"
    );
  }

  if (importRecord.status !== "PENDING") {
    throw createServiceError(
      "This import is already being processed or has already been executed.",
      409,
      "IMPORT_NOT_PENDING"
    );
  }

  if (!importRecord.columnMapping) {
    throw createServiceError(
      "Please save a valid column mapping before executing this import.",
      400,
      "MAPPING_REQUIRED"
    );
  }

  if (!importRecord.validatedAt) {
    throw createServiceError(
      "Please validate this import before executing it.",
      400,
      "VALIDATION_REQUIRED"
    );
  }

  // Atomically claim the PENDING validated import for execution
  const startedAt = new Date();
  const claimResult = await prisma.leadImport.updateMany({
    where: {
      id: importRecord.id,
      organizationId: user.organizationId,
      status: "PENDING",
      validatedAt: { not: null },
    },
    data: {
      status: "PROCESSING",
      startedAt,
    },
  });

  if (claimResult.count === 0) {
    throw createServiceError(
      "This import is already being processed, has already been executed, or requires validation.",
      409,
      "IMPORT_CLAIM_FAILED"
    );
  }

  let finalized = false;

  try {
    const resolvedFilePath = await resolveAndVerifyImportFile(importRecord);
    const { headers, rows } = readSpreadsheetRowsForValidation(
      resolvedFilePath,
      importRecord.fileName
    );
    const validatedMapping = validateColumnMapping(
      importRecord.columnMapping,
      headers
    );

    const prepared = classifyAndPrepareRows(rows, validatedMapping);

    let resultSummary = null;
    let attempt = 0;

    while (attempt <= MAX_EXECUTION_RETRIES) {
      try {
        resultSummary = await prisma.$transaction(
          async (tx) => {
            const existingLeads = await tx.lead.findMany({
              where: { organizationId: user.organizationId },
              select: { phone: true },
            });

            const existingPhoneKeys = buildPhoneKeySetFromLeads(existingLeads);

            const leadsToInsert = [];
            const errorRecords = prepared.staticErrors.map((err) => ({
              importId: importRecord.id,
              rowNumber: err.rowNumber,
              rowData: err.rowData,
              errorMessage: err.errorMessage,
            }));

            let duplicateRows = prepared.duplicateRows;
            const failedRows = prepared.failedRows;
            const emptyRows = prepared.emptyRows;

            for (const candidate of prepared.validCandidates) {
              if (existingPhoneKeys.has(candidate.phoneComparisonKey)) {
                duplicateRows += 1;
                errorRecords.push({
                  importId: importRecord.id,
                  rowNumber: candidate.rowNumber,
                  rowData: candidate.rowData,
                  errorMessage:
                    "Duplicate phone number: already exists in the CRM for this organization.",
                });
                continue;
              }

              existingPhoneKeys.add(candidate.phoneComparisonKey);
              leadsToInsert.push({
                organizationId: user.organizationId,
                assignedToId: null,
                fullName: candidate.normalizedData.fullName,
                email: candidate.normalizedData.email,
                phone: candidate.normalizedData.phone,
                alternatePhone: candidate.normalizedData.alternatePhone,
                company: candidate.normalizedData.company,
                designation: candidate.normalizedData.designation,
                source: candidate.normalizedData.source,
                status: candidate.normalizedData.status,
                notes: candidate.normalizedData.notes,
              });
            }

            let importedRows = 0;
            for (let i = 0; i < leadsToInsert.length; i += LEAD_INSERT_BATCH_SIZE) {
              const batch = leadsToInsert.slice(i, i + LEAD_INSERT_BATCH_SIZE);
              const insertResult = await tx.lead.createMany({ data: batch });
              importedRows += insertResult.count;
            }

            await tx.leadImportError.deleteMany({
              where: { importId: importRecord.id },
            });

            for (let i = 0; i < errorRecords.length; i += ERROR_INSERT_BATCH_SIZE) {
              await tx.leadImportError.createMany({
                data: errorRecords.slice(i, i + ERROR_INSERT_BATCH_SIZE),
              });
            }

            const totalRows = importedRows + duplicateRows + failedRows + emptyRows;

            let finalStatus;
            if (importedRows > 0 && duplicateRows === 0 && failedRows === 0) {
              finalStatus = "COMPLETED";
            } else if (importedRows > 0) {
              finalStatus = "PARTIALLY_COMPLETED";
            } else {
              finalStatus = "FAILED";
            }

            await tx.leadImport.update({
              where: {
                id: importRecord.id,
                organizationId: user.organizationId,
              },
              data: {
                status: finalStatus,
                totalRows,
                importedRows,
                duplicateRows,
                failedRows,
                completedAt: new Date(),
              },
            });

            return {
              importId: importRecord.id,
              status: finalStatus,
              totalRows,
              importedRows,
              duplicateRows,
              failedRows,
              emptyRows,
            };
          },
          {
            isolationLevel: "Serializable",
            maxWait: 10000,
            timeout: 60000,
          }
        );

        break;
      } catch (txError) {
        if (txError.code === "P2034" && attempt < MAX_EXECUTION_RETRIES) {
          attempt += 1;
          continue;
        }
        throw txError;
      }
    }

    finalized = true;

    if (resultSummary.importedRows === 0) {
      const error = createServiceError(
        "No valid leads are available to import.",
        400,
        "NO_VALID_ROWS"
      );
      error.data = resultSummary;
      throw error;
    }

    return resultSummary;
  } finally {
    if (!finalized) {
      await prisma.leadImport
        .updateMany({
          where: {
            id: importRecord.id,
            organizationId: user.organizationId,
            status: "PROCESSING",
          },
          data: {
            status: "FAILED",
            completedAt: new Date(),
          },
        })
        .catch((releaseError) => {
          console.error(
            "Failed to finalize failed import status:",
            releaseError.message
          );
        });
    }
  }
};

export const getImportHistory = async (query, user) => {
  if (!user?.organizationId) {
    throw createServiceError(
      "Authenticated organization is required.",
      400,
      "BAD_REQUEST"
    );
  }

  const {
    page = 1,
    limit = 10,
    search,
    status,
    sortBy = "createdAt",
    sortOrder = "desc",
  } = query;

  const where = {
    organizationId: user.organizationId,
  };

  if (status) {
    where.status = status;
  }

  if (search) {
    where.fileName = {
      contains: search,
      mode: "insensitive",
    };
  }

  const skip = (page - 1) * limit;

  const [records, totalRecords] = await prisma.$transaction([
    prisma.leadImport.findMany({
      where,
      skip,
      take: limit,
      orderBy: { [sortBy]: sortOrder },
      select: {
        id: true,
        fileName: true,
        fileType: true,
        fileSize: true,
        status: true,
        totalRows: true,
        importedRows: true,
        duplicateRows: true,
        failedRows: true,
        startedAt: true,
        validatedAt: true,
        completedAt: true,
        createdAt: true,
        updatedAt: true,
        createdBy: {
          select: {
            id: true,
            fullName: true,
            email: true,
          },
        },
      },
    }),
    prisma.leadImport.count({ where }),
  ]);

  const imports = records.map(({ id, ...rest }) => ({
    importId: id,
    ...rest,
  }));

  return {
    imports,
    pagination: {
      page,
      limit,
      totalRecords,
      totalPages: Math.ceil(totalRecords / limit),
    },
  };
};

export const getImportDetails = async (importId, user) => {
  if (!importId || !user?.organizationId) {
    throw createServiceError(
      "Import ID and authenticated organization are required.",
      400,
      "BAD_REQUEST"
    );
  }

  const record = await prisma.leadImport.findFirst({
    where: {
      id: importId,
      organizationId: user.organizationId,
    },
    select: {
      id: true,
      fileName: true,
      fileType: true,
      fileSize: true,
      status: true,
      totalRows: true,
      importedRows: true,
      duplicateRows: true,
      failedRows: true,
      columnMapping: true,
      startedAt: true,
      validatedAt: true,
      completedAt: true,
      createdAt: true,
      updatedAt: true,
      createdBy: {
        select: {
          id: true,
          fullName: true,
          email: true,
        },
      },
      _count: {
        select: {
          errors: true,
        },
      },
    },
  });

  if (!record) {
    throw createServiceError(
      "Lead import record not found.",
      404,
      "IMPORT_NOT_FOUND"
    );
  }

  const { id, _count, ...rest } = record;

  return {
    importId: id,
    ...rest,
    columnMapping: rest.columnMapping ?? null,
    validationSummary: rest.validatedAt
      ? {
          isValidated: true,
          validatedAt: rest.validatedAt,
          totalRows: rest.totalRows,
          importedRows: rest.importedRows,
          duplicateRows: rest.duplicateRows,
          failedRows: rest.failedRows,
          errorRecordsCount: _count.errors,
        }
      : null,
  };
};

export const getImportErrors = async (importId, query, user) => {
  if (!importId || !user?.organizationId) {
    throw createServiceError(
      "Import ID and authenticated organization are required.",
      400,
      "BAD_REQUEST"
    );
  }

  const importRecord = await prisma.leadImport.findFirst({
    where: {
      id: importId,
      organizationId: user.organizationId,
    },
    select: { id: true },
  });

  if (!importRecord) {
    throw createServiceError(
      "Lead import record not found.",
      404,
      "IMPORT_NOT_FOUND"
    );
  }

  const {
    page = 1,
    limit = 10,
    rowNumber,
    search,
    sortOrder = "asc",
  } = query;

  const where = {
    importId: importRecord.id,
  };

  if (rowNumber !== undefined) {
    where.rowNumber = rowNumber;
  }

  if (search) {
    where.errorMessage = {
      contains: search,
      mode: "insensitive",
    };
  }

  const skip = (page - 1) * limit;

  const [errors, totalRecords] = await prisma.$transaction([
    prisma.leadImportError.findMany({
      where,
      skip,
      take: limit,
      orderBy: { rowNumber: sortOrder },
      select: {
        id: true,
        rowNumber: true,
        rowData: true,
        errorMessage: true,
        createdAt: true,
      },
    }),
    prisma.leadImportError.count({ where }),
  ]);

  return {
    importId: importRecord.id,
    errors,
    pagination: {
      page,
      limit,
      totalRecords,
      totalPages: Math.ceil(totalRecords / limit),
    },
  };
};

export const getImportStatistics = async (user) => {
  if (!user?.organizationId) {
    throw createServiceError(
      "Authenticated organization is required.",
      400,
      "BAD_REQUEST"
    );
  }

  const where = {
    organizationId: user.organizationId,
  };

  const [statusGroups, aggregates] = await prisma.$transaction([
    prisma.leadImport.groupBy({
      by: ["status"],
      where,
      _count: { _all: true },
    }),
    prisma.leadImport.aggregate({
      where,
      _count: { _all: true },
      _sum: {
        importedRows: true,
        duplicateRows: true,
        failedRows: true,
      },
    }),
  ]);

  const statusMap = {
    PENDING: 0,
    PROCESSING: 0,
    COMPLETED: 0,
    PARTIALLY_COMPLETED: 0,
    FAILED: 0,
  };

  for (const group of statusGroups) {
    statusMap[group.status] = group._count._all;
  }

  return {
    totalImports: aggregates._count._all,
    completedImports: statusMap.COMPLETED,
    partiallyCompletedImports: statusMap.PARTIALLY_COMPLETED,
    failedImports: statusMap.FAILED,
    pendingImports: statusMap.PENDING,
    processingImports: statusMap.PROCESSING,
    totalImportedLeads: aggregates._sum.importedRows ?? 0,
    totalDuplicateRows: aggregates._sum.duplicateRows ?? 0,
    totalFailedRows: aggregates._sum.failedRows ?? 0,
  };
};

const sanitizeFormulaValue = (value) => {
  const str = String(value ?? "");
  if (!str) return "";

  if (/^[\s]*[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }

  return str;
};

const escapeCsvField = (value) => {
  const str = String(value ?? "");
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
};

const buildDownloadFileName = (originalFileName, importId, format) => {
  const baseName = path
    .basename(String(originalFileName || "lead-import"), path.extname(String(originalFileName || "")))
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);

  const safeBase = baseName || "lead-import";
  const shortId = String(importId).slice(0, 8);
  return `${safeBase}-errors-${shortId}.${format}`;
};

const resolveErrorType = (errorMessage) => {
  return /\bduplicate\b/i.test(String(errorMessage ?? ""))
    ? "DUPLICATE"
    : "INVALID";
};

const mapErrorRecordToReportRow = (errorRecord, columnMapping) => {
  const rowData =
    errorRecord.rowData && typeof errorRecord.rowData === "object"
      ? errorRecord.rowData
      : {};

  const getMappedCell = (crmField) => {
    const sourceHeader = columnMapping?.[crmField];
    if (!sourceHeader) return "";
    return sanitizeFormulaValue(rowData[sourceHeader]);
  };

  return [
    errorRecord.rowNumber,
    getMappedCell("fullName"),
    getMappedCell("phone"),
    getMappedCell("email"),
    getMappedCell("company"),
    getMappedCell("designation"),
    resolveErrorType(errorRecord.errorMessage),
    sanitizeFormulaValue(errorRecord.errorMessage),
  ];
};

const buildCsvErrorReportBuffer = (rows) => {
  const lines = [ERROR_REPORT_HEADERS.map(escapeCsvField).join(",")];

  for (const row of rows) {
    lines.push(row.map(escapeCsvField).join(","));
  }

  // Prepend UTF-8 BOM so Excel opens Unicode text accurately
  return Buffer.from(`\uFEFF${lines.join("\r\n")}`, "utf8");
};

const buildXlsxErrorReportBuffer = (rows) => {
  const worksheet = XLSX.utils.aoa_to_sheet([ERROR_REPORT_HEADERS, ...rows]);
  worksheet["!cols"] = ERROR_REPORT_COL_WIDTHS;

  // Ensure every user-supplied cell is explicitly stored as plain string, never a formula
  for (let rowIndex = 1; rowIndex <= rows.length; rowIndex += 1) {
    for (let colIndex = 1; colIndex < ERROR_REPORT_HEADERS.length; colIndex += 1) {
      const cellAddress = XLSX.utils.encode_cell({ r: rowIndex, c: colIndex });
      const cell = worksheet[cellAddress];
      if (cell) {
        cell.t = "s";
        cell.v = String(cell.v ?? "");
        delete cell.f;
        delete cell.w;
      }
    }
  }

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Import Errors");

  return XLSX.write(workbook, {
    type: "buffer",
    bookType: "xlsx",
  });
};

export const generateImportErrorReport = async (importId, format, user) => {
  const normalizedFormat = String(format ?? "xlsx").trim().toLowerCase();

  if (!ERROR_REPORT_FORMATS.includes(normalizedFormat)) {
    throw createServiceError(
      `Unsupported report format "${format}". Allowed formats: ${ERROR_REPORT_FORMATS.join(", ")}.`,
      400,
      "INVALID_REPORT_FORMAT"
    );
  }

  if (!importId || !user?.organizationId) {
    throw createServiceError(
      "Import ID and authenticated organization are required.",
      400,
      "BAD_REQUEST"
    );
  }

  const importRecord = await prisma.leadImport.findFirst({
    where: {
      id: importId,
      organizationId: user.organizationId,
    },
    select: {
      id: true,
      fileName: true,
      columnMapping: true,
    },
  });

  if (!importRecord) {
    throw createServiceError(
      "Lead import record not found.",
      404,
      "IMPORT_NOT_FOUND"
    );
  }

  const columnMapping =
    importRecord.columnMapping &&
    typeof importRecord.columnMapping === "object" &&
    !Array.isArray(importRecord.columnMapping)
      ? importRecord.columnMapping
      : null;

  const reportRows = [];
  let skip = 0;

  while (true) {
    const batch = await prisma.leadImportError.findMany({
      where: { importId: importRecord.id },
      orderBy: [{ rowNumber: "asc" }, { createdAt: "asc" }],
      skip,
      take: ERROR_EXPORT_BATCH_SIZE,
      select: {
        rowNumber: true,
        rowData: true,
        errorMessage: true,
      },
    });

    if (batch.length === 0) {
      break;
    }

    for (const errorRecord of batch) {
      reportRows.push(mapErrorRecordToReportRow(errorRecord, columnMapping));
    }

    if (batch.length < ERROR_EXPORT_BATCH_SIZE) {
      break;
    }

    skip += ERROR_EXPORT_BATCH_SIZE;
  }

  const fileName = buildDownloadFileName(
    importRecord.fileName,
    importRecord.id,
    normalizedFormat
  );

  if (normalizedFormat === "csv") {
    return {
      buffer: buildCsvErrorReportBuffer(reportRows),
      fileName,
      contentType: "text/csv; charset=utf-8",
      rowCount: reportRows.length,
    };
  }

  return {
    buffer: buildXlsxErrorReportBuffer(reportRows),
    fileName,
    contentType:
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    rowCount: reportRows.length,
  };
};
