import React, { useCallback, useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { errorMessage } from "../../api/client";
import { addEnterpriseAttachment, getEnterpriseMeta, listChecklists, markEnterpriseReminderDone, type Json } from "../../api/enterprise";
import { useAuth } from "../../auth/AuthProvider";
import { fmtDate, financialYears, money, PERIOD_OPTIONS, SEVERITY_TONE, splitMonths, monthsFrom, tenureLabel, tone, type Period, type WebTone } from "../../lib/enterprise";
import { openProtectedFile } from "../../lib/openFile";
import { useTheme } from "../../theme/ThemeProvider";
import { glassShadow, radius } from "../../theme/tokens";
import { AttachButton } from "../AttachButton";
import { DateTimeField } from "../DateTimeField";
import { Badge, Button, Field, Icon, InlineError, Select, Text, Toggle, Wallpaper, type IconName } from "../../ui";

/*
 * The building blocks of the Enterprise Offices screens, the phone versions
 * of the web's dbUi (Panel, Stat, Tag, Table, Modal, Input, Select…) and
 * enterpriseWidgets (attachments, reminders).
 */

/* ---------- access ---------- */
export const useEnterpriseAccess = () => {
  const { user, access } = useAuth();
  const role = String(user?.role || "").toUpperCase();
  return {
    isAdmin: role === "ADMIN",
    canManage: role === "ADMIN" || role === "MANAGER",
    // Protected files: the Admin, or a user allowed to download client documents.
    canDownload: role === "ADMIN" || Boolean(access?.canDownloadClientDocuments),
  };
};

let metaCache: Json | null = null;
export const useEnterpriseMeta = () => {
  const [meta, setMeta] = useState<Json | null>(metaCache);
  useEffect(() => {
    if (metaCache) return;
    getEnterpriseMeta()
      .then((m) => {
        metaCache = m;
        setMeta(m);
      })
      .catch(() => {});
  }, []);
  return meta;
};

let checklistCache: Json[] | null = null;
/* The company's checklist items for one entity type (entity-level documents only). */
export const useEntityItems = (entityType: string) => {
  const [lists, setLists] = useState<Json[] | null>(checklistCache);
  useEffect(() => {
    if (checklistCache) return;
    listChecklists()
      .then((d) => {
        checklistCache = d.checklists || [];
        setLists(checklistCache);
      })
      .catch(() => {});
  }, []);
  return ((lists || []).find((c) => c.entityType === entityType)?.items || []).filter((i: Json) => i.scope === "ENTITY") as { key: string; label: string; required?: boolean; hint?: string }[];
};

/* ---------- layout ---------- */
export const PageHead = ({ title, description, action }: { title: string; description?: string; action?: React.ReactNode }) => (
  <View style={styles.pageHead}>
    <Text variant="display">{title}</Text>
    {description ? (
      <Text variant="small" color="muted">
        {description}
      </Text>
    ) : null}
    {action ? <View style={styles.headAction}>{action}</View> : null}
  </View>
);

export const Panel = ({ title, icon, action, children }: { title: string; icon?: IconName; action?: React.ReactNode; children?: React.ReactNode }) => {
  const { colors } = useTheme();
  return (
    <View style={[styles.panel, { backgroundColor: colors.surface, borderColor: colors.border }, glassShadow(colors, 0.08)]}>
      <View style={styles.panelHead}>
        {icon ? <Icon name={icon} size={16} color={colors.primary} /> : null}
        <Text variant="heading" style={styles.flex}>
          {title}
        </Text>
      </View>
      {action ? <View style={styles.panelAction}>{action}</View> : null}
      {children}
    </View>
  );
};

/* A figure with its label and an optional note; tones as on the web. */
export const Stat = ({ label, value, tone: t, note }: { label: string; value: React.ReactNode; tone?: WebTone; note?: string }) => {
  const { colors } = useTheme();
  const fg = t && t !== "mute" ? ({ ok: colors.success, bad: colors.danger, warn: colors.warning, info: colors.info, vio: colors.violet, a: colors.primary } as Record<string, string>)[t] : colors.text;
  return (
    <View style={[styles.stat, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}>
      <Text variant="tiny" color="muted" numberOfLines={2}>
        {label}
      </Text>
      <Text variant="heading" color={fg} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={styles.statValue}>
        {value as string}
      </Text>
      {note ? (
        <Text variant="tiny" color="faint" numberOfLines={3} style={styles.statNote}>
          {note}
        </Text>
      ) : null}
    </View>
  );
};
export const StatGrid = ({ children }: { children: React.ReactNode }) => <View style={styles.grid}>{children}</View>;

export const Tag = ({ t, children }: { t?: WebTone; children: React.ReactNode }) => <Badge label={String(children)} tone={tone(t)} />;

/* Label on the left, value on the right, a hairline above. */
export const Row = ({ label, children }: { label: string; children?: React.ReactNode }) => {
  const { colors } = useTheme();
  return (
    <View style={[styles.row, { borderTopColor: colors.divider }]}>
      <Text variant="small" color="muted" style={styles.rowLabel}>
        {label}
      </Text>
      <View style={styles.rowValue}>{typeof children === "string" || typeof children === "number" || children == null ? <Text variant="smallStrong" align="right">{children == null || children === "" ? "–" : String(children)}</Text> : children}</View>
    </View>
  );
};

export type Column = { label: string; render: (row: Json) => React.ReactNode; right?: boolean };
/*
 * The web's tables as a list: each row is a block with its first column as
 * the heading and the others as label · value lines, then any buttons.
 */
export const DataList = ({ rows, columns, empty, rowKey, onRow, actions }: {
  rows: Json[];
  columns: Column[];
  empty?: string;
  rowKey?: (row: Json, index: number) => string;
  onRow?: (row: Json) => void;
  actions?: (row: Json) => React.ReactNode;
}) => {
  const { colors } = useTheme();
  if (!rows.length) return <Text variant="small" color="faint" style={styles.empty}>{empty || "Nothing here"}</Text>;
  const [head, ...rest] = columns;
  return (
    <View>
      {rows.map((row, index) => {
        const body = (
          <>
            <View style={styles.listHead}>
              <View style={styles.flex}>{asText(head.render(row), "bodyStrong")}</View>
              {onRow ? <Icon name="chevron-forward" size={15} color={colors.textFaint} /> : null}
            </View>
            {rest.map((column, i) => {
              const value = column.render(row);
              if (value === null || value === undefined || value === "") return null;
              return (
                <View key={i} style={styles.listLine}>
                  {column.label ? (
                    <Text variant="small" color="muted" style={styles.listLabel}>
                      {column.label}
                    </Text>
                  ) : null}
                  <View style={[styles.flex, column.label ? styles.alignEnd : null]}>{asText(value, "small", column.label ? "right" : "left")}</View>
                </View>
              );
            })}
            {actions ? <View style={styles.actions}>{actions(row)}</View> : null}
          </>
        );
        const key = rowKey ? rowKey(row, index) : String(row?._id || index);
        const style = [styles.listRow, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider }];
        return onRow ? (
          <Pressable key={key} onPress={() => onRow(row)} accessibilityRole="button" style={({ pressed }) => [...style, pressed && { backgroundColor: colors.surfaceAlt }]}>
            {body}
          </Pressable>
        ) : (
          <View key={key} style={style}>
            {body}
          </View>
        );
      })}
    </View>
  );
};
const asText = (value: React.ReactNode, variant: "bodyStrong" | "small", align: "left" | "right" = "left") =>
  typeof value === "string" || typeof value === "number" ? (
    <Text variant={variant} align={align}>
      {String(value)}
    </Text>
  ) : (
    value
  );

export const Btn = ({ label, onPress, primary, icon, disabled }: { label: string; onPress?: () => void; primary?: boolean; icon?: IconName; disabled?: boolean }) => (
  <Button label={label} onPress={onPress} icon={icon} disabled={disabled} size="sm" variant={primary ? "primary" : "secondary"} />
);
export const BtnRow = ({ children }: { children: React.ReactNode }) => <View style={styles.actions}>{children}</View>;

export const Note = ({ children }: { children: React.ReactNode }) => (
  <Text variant="tiny" color="faint" style={styles.note}>
    {children as string}
  </Text>
);

export const LinkText = ({ label, onPress }: { label: string; onPress: () => void }) => (
  <Pressable onPress={onPress} accessibilityRole="link" hitSlop={6}>
    <Text variant="smallStrong" color="primary">
      {label}
    </Text>
  </Pressable>
);

/* Office name that opens the office. */
export const OfficeLink = ({ id, label }: { id?: string; label: string }) => {
  const navigation = useNavigation();
  if (!id) return <Text variant="small">{label || "—"}</Text>;
  return <LinkText label={label} onPress={() => navigation.navigate("EnterpriseOffice", { officeId: String(id) })} />;
};

/* ---------- forms ---------- */
/* A full-screen form over the page, with Cancel and the primary action, like the web's Modal. */
export const FormModal = ({
  title,
  onClose,
  onSave,
  saveLabel = "Save",
  saving,
  error,
  children,
  footer,
}: {
  title: string;
  onClose: () => void;
  onSave?: () => void;
  saveLabel?: string;
  saving?: boolean;
  error?: string | null;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) => {
  const { colors, reduceMotion } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible animationType={reduceMotion ? "none" : "slide"} onRequestClose={onClose} statusBarTranslucent presentationStyle="fullScreen">
      <View style={[styles.flex, { backgroundColor: colors.wallBase }]}>
        <Wallpaper />
        <View style={[styles.formHead, { paddingTop: insets.top + 8, borderBottomColor: colors.divider }]}>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Cancel" hitSlop={8}>
            <Text variant="bodyStrong" color="muted">
              Cancel
            </Text>
          </Pressable>
          <Text variant="heading" numberOfLines={1} align="center" style={styles.flex}>
            {title}
          </Text>
          <View style={styles.formHeadSide} />
        </View>
        <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
          <ScrollView contentContainerStyle={styles.formBody} keyboardShouldPersistTaps="handled">
            {children}
            <InlineError message={error} />
          </ScrollView>
          <View style={[styles.formFoot, { backgroundColor: colors.modal, borderTopColor: colors.divider, paddingBottom: Math.max(insets.bottom, 12) + 6 }]}>
            {footer || (onSave ? <Button label={saving ? "Saving…" : saveLabel} loading={saving} onPress={onSave} style={styles.flex} /> : <Button label="Close" variant="secondary" onPress={onClose} style={styles.flex} />)}
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
};

/* A titled group inside a form (the web's FormGroup / glass field box). */
export const Group = ({ title, icon, children, action }: { title?: string; icon?: IconName; children: React.ReactNode; action?: React.ReactNode }) => {
  const { colors } = useTheme();
  return (
    <View style={[styles.group, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      {title ? (
        <View style={styles.groupHead}>
          {icon ? <Icon name={icon} size={15} color={colors.primary} /> : null}
          <Text variant="smallStrong" style={styles.flex}>
            {title}
          </Text>
          {action}
        </View>
      ) : null}
      {children}
    </View>
  );
};

export const TextIn = ({ label, value, onChange, placeholder, hint, multiline, keyboard, required }: {
  label?: string;
  value: unknown;
  onChange: (v: string) => void;
  placeholder?: string;
  hint?: string;
  multiline?: boolean;
  keyboard?: "number" | "email" | "phone";
  required?: boolean;
}) => (
  <Field
    label={label ? `${label}${required ? " *" : ""}` : undefined}
    value={value === null || value === undefined ? "" : String(value)}
    onChangeText={onChange}
    placeholder={placeholder}
    hint={hint}
    multiline={multiline}
    keyboardType={keyboard === "number" ? "decimal-pad" : keyboard === "email" ? "email-address" : keyboard === "phone" ? "phone-pad" : "default"}
    autoCapitalize={keyboard === "email" ? "none" : undefined}
  />
);

/* A YYYY-MM-DD date, as the web's <input type="date">. */
const toLocal = (iso: string) => {
  const s = String(iso || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const fromLocal = (d: Date | null) => (d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}` : "");
export const DateIn = ({ label, value, onChange, hint }: { label: string; value?: string; onChange: (iso: string) => void; hint?: string }) => (
  <View style={styles.gap4}>
    <DateTimeField label={label} mode="date" value={toLocal(value || "")} onChange={(d) => onChange(fromLocal(d))} clearable />
    {hint ? (
      <Text variant="tiny" color="faint">
        {hint}
      </Text>
    ) : null}
  </View>
);

export const SelectIn = ({ label, value, onChange, options, placeholder, required }: {
  label?: string;
  value?: string | null;
  onChange: (v: string) => void;
  options: { key: string; label: string }[];
  placeholder?: string;
  required?: boolean;
}) => (
  <Select
    label={label ? `${label}${required ? " *" : ""}` : undefined}
    title={label}
    value={value || ""}
    onChange={(v) => onChange(String(v))}
    options={options}
    placeholder={placeholder || "Choose"}
    allowClear={placeholder !== undefined}
    clearLabel={placeholder}
  />
);

export const CheckIn = ({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) => <Toggle label={label} value={Boolean(value)} onChange={onChange} />;

/* Years + months side by side, saved as total months (4.3). */
export const YearsMonths = ({ label, total, onChange, hint }: { label: string; total: unknown; onChange: (v: number | "") => void; hint?: string }) => {
  const { years, months } = splitMonths(total || 0);
  const set = (y: unknown, m: unknown) => onChange(monthsFrom(y, m) || "");
  return (
    <View style={styles.gap4}>
      <Text variant="smallStrong" color="muted">
        {label}
      </Text>
      <View style={styles.pair}>
        <View style={styles.flex}>
          <TextIn value={total ? years : ""} onChange={(v) => set(v, months)} placeholder="Years" keyboard="number" />
        </View>
        <View style={styles.flex}>
          <TextIn value={total ? months : ""} onChange={(v) => set(years, Math.min(11, Number(v) || 0))} placeholder="Months" keyboard="number" />
        </View>
      </View>
      <Text variant="tiny" color="faint">
        {total ? tenureLabel(total) : hint || "e.g. 11 months, 1 year 11 months, 9 years"}
      </Text>
    </View>
  );
};

export const Pair = ({ children }: { children: React.ReactNode }) => <View style={styles.pair}>{React.Children.map(children, (c) => (c ? <View style={styles.flex}>{c}</View> : null))}</View>;

/* ---------- files ---------- */
/* Pick a file and upload it to the protected folder; calls onUploaded({ url, name }). */
export const FilePick = ({ label = "Attach", onUploaded, onError, disabled }: { label?: string; onUploaded: (f: { url: string; name: string }) => void | Promise<void>; onError?: (m: string) => void; disabled?: boolean }) => (
  <AttachButton
    category="enterprise-documents"
    label={label}
    disabled={disabled}
    onUploaded={async (file) => {
      try {
        await onUploaded({ url: file.url, name: file.fileName });
      } catch (err) {
        onError?.(errorMessage(err, "Upload failed"));
      }
    }}
    renderTrigger={(open, busy) => <Btn label={busy ? "Uploading…" : label} icon="attach-outline" disabled={disabled || busy} onPress={open} />}
  />
);

/* Opens a protected file, or says it is restricted. */
export const FileLink = ({ url, name, canDownload, label, onError }: { url?: string; name?: string; canDownload: boolean; label?: string; onError?: (m: string) => void }) => {
  if (!url) return null;
  if (!canDownload)
    return (
      <Text variant="tiny" color="faint">
        {label ? `${label} · ` : ""}restricted
      </Text>
    );
  return <LinkText label={label || name || "Open"} onPress={() => openProtectedFile(url, name || label || "document").catch((err) => onError?.(errorMessage(err)))} />;
};

/* Files already on a record, with Attach to add one more. */
export const Attachments = ({ files = [], canDownload, target, id, onChanged, onError }: { files?: Json[]; canDownload: boolean; target?: string; id?: string; onChanged?: () => void; onError?: (m: string) => void }) => (
  <View style={styles.attach}>
    {files.map((f, i) => (
      <FileLink key={i} url={f.url} name={f.name} label={f.name || `File ${i + 1}`} canDownload={canDownload} onError={onError} />
    ))}
    {target && id ? (
      <FilePick
        label={files.length ? "Add" : "Attach"}
        onError={onError}
        onUploaded={async (file) => {
          await addEnterpriseAttachment({ target, id, ...file });
          onChanged?.();
        }}
      />
    ) : null}
  </View>
);

/* ---------- reminders ---------- */
export const ReminderList = ({ reminders = [], onChanged, onError, showOffice = true, empty = "No open reminders" }: { reminders?: Json[]; onChanged?: () => void; onError?: (m: string) => void; showOffice?: boolean; empty?: string }) => {
  const { colors } = useTheme();
  const done = async (r: Json) => {
    try {
      await markEnterpriseReminderDone(r._id);
      onChanged?.();
    } catch (e) {
      onError?.(errorMessage(e));
    }
  };
  if (!reminders.length) return <Text variant="small" color="faint" style={styles.empty}>{empty}</Text>;
  return (
    <View>
      {reminders.map((r, i) => (
        <View key={r._id} style={[styles.listRow, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider }]}>
          <View style={styles.inline}>
            <Icon name="notifications" size={14} color={r.severity === "high" ? colors.danger : colors.warning} />
            <Tag t={SEVERITY_TONE[r.severity] || "mute"}>{r.severity}</Tag>
            {showOffice ? <OfficeLink id={r.officeId} label={r.officeName} /> : null}
          </View>
          <Text variant="small">{r.message}</Text>
          <Text variant="tiny" color="muted">
            {[r.dueDate ? fmtDate(r.dueDate) : "", r.amount ? money(r.amount) : ""].filter(Boolean).join(" · ")}
          </Text>
          <BtnRow>
            <Btn label="Done" icon="checkmark" onPress={() => done(r)} />
          </BtnRow>
        </View>
      ))}
    </View>
  );
};

/* ---------- period ---------- */
export const PeriodPicker = ({ value, onChange }: { value: Period; onChange: (p: Period) => void }) => (
  <View style={styles.gap8}>
    <SelectIn label="Period" value={value.period} onChange={(period) => onChange({ ...value, period })} options={PERIOD_OPTIONS} />
    {value.period === "FY" ? (
      <SelectIn label="Financial year" value={value.financialYear} onChange={(financialYear) => onChange({ ...value, financialYear })} options={financialYears().map((y) => ({ key: y, label: `FY ${y}` }))} />
    ) : null}
    {value.period === "CUSTOM" ? (
      <Pair>
        <DateIn label="From" value={value.from} onChange={(from) => onChange({ ...value, from })} />
        <DateIn label="To" value={value.to} onChange={(to) => onChange({ ...value, to })} />
      </Pair>
    ) : null}
  </View>
);

/* ---------- a question with a text answer (the web's window.prompt) ---------- */
export const usePrompt = () => {
  const [state, setState] = useState<{ title: string; value: string; number?: boolean } | null>(null);
  const resolver = useRef<((v: string | null) => void) | null>(null);
  const ask = useCallback(
    (title: string, initial: unknown = "", number = false) =>
      new Promise<string | null>((resolve) => {
        resolver.current = resolve;
        setState({ title, value: initial === null || initial === undefined ? "" : String(initial), number });
      }),
    [],
  );
  const finish = (v: string | null) => {
    resolver.current?.(v);
    resolver.current = null;
    setState(null);
  };
  const element = state ? (
    <FormModal title="" onClose={() => finish(null)} onSave={() => finish(state.value)} saveLabel="OK">
      <Text variant="bodyStrong">{state.title}</Text>
      <TextIn value={state.value} onChange={(value) => setState((s) => (s ? { ...s, value } : s))} keyboard={state.number ? "number" : undefined} multiline={!state.number} />
    </FormModal>
  ) : null;
  return { ask, element };
};

/* ---------- loading ---------- */
/* Runs an async action with its error shown, like the web's try / toErrorMessage. */
export const useAction = (setError: (m: string) => void) =>
  useCallback(
    async (fn: () => Promise<unknown>) => {
      try {
        await fn();
        return true;
      } catch (e) {
        setError(errorMessage(e));
        return false;
      }
    },
    [setError],
  );

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  gap4: { gap: 4 },
  gap8: { gap: 8 },
  pageHead: { gap: 2 },
  headAction: { marginTop: 10, flexDirection: "row", flexWrap: "wrap", gap: 8 },
  panel: { borderWidth: 1, borderRadius: radius.xl, padding: 14, gap: 10 },
  panelHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  panelAction: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  stat: { flexBasis: "47%", flexGrow: 1, borderWidth: 1, borderRadius: radius.lg, padding: 11, gap: 2 },
  statValue: { fontSize: 17 },
  statNote: { marginTop: 1 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  row: { flexDirection: "row", gap: 12, paddingVertical: 7, borderTopWidth: StyleSheet.hairlineWidth },
  rowLabel: { width: "38%" },
  rowValue: { flex: 1, alignItems: "flex-end" },
  empty: { paddingVertical: 8 },
  listRow: { paddingVertical: 10, gap: 4 },
  listHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  listLine: { flexDirection: "row", gap: 10 },
  listLabel: { width: "40%" },
  alignEnd: { alignItems: "flex-end" },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 4 },
  note: { lineHeight: 15 },
  formHead: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, paddingBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  formHeadSide: { width: 52 },
  formBody: { padding: 16, gap: 14, paddingBottom: 40 },
  formFoot: { flexDirection: "row", gap: 10, paddingHorizontal: 16, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth },
  group: { borderWidth: 1, borderRadius: radius.lg, padding: 12, gap: 10 },
  groupHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  pair: { flexDirection: "row", gap: 10 },
  attach: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 },
  inline: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 },
});
