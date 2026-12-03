import React, { useLayoutEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import { BrokerPhoneHint } from "../../components/BrokerPhoneHint";
import { DateTimeField } from "../../components/DateTimeField";
import { useTheme } from "../../theme/ThemeProvider";
import { PickerSheet } from "../../ui/PickerSheet";
import { errorMessage } from "../../api/client";
import { createLead } from "../../api/leads";
import { validateNewLead } from "../../lib/leadForm";
import type { RootScreenProps } from "../../navigation/types";
import { Body, Button, Field, Icon, InlineError, Select, Text } from "../../ui";

const SOURCES = [
  { key: "DIRECT_CALL", label: "Direct call" },
  { key: "DIRECT_VISIT", label: "Walk-in" },
  { key: "REFERENCE", label: "Reference" },
  { key: "BROKER", label: "Broker" },
  { key: "WEBSITE", label: "Website" },
  { key: "JUSTDIAL", label: "JustDial" },
  { key: "99ACRES", label: "99acres" },
  { key: "MYBRICKS", label: "MyBricks" },
  { key: "OLX", label: "OLX" },
];

const TEMPERATURES = [
  { key: "HOT", label: "Hot" },
  { key: "WARM", label: "Warm" },
  { key: "COLD", label: "Cold" },
];

export const AddLeadScreen = ({ navigation }: RootScreenProps<"AddLead">) => {
  const [form, setForm] = useState({ name: "", phone: "", email: "", city: "", company: "", projectInterested: "" });
  const [sourceChannel, setSourceChannel] = useState("");
  const [temperature, setTemperature] = useState("WARM");
  // When the lead came in (same as the web's "Lead time"); empty = just now.
  const [leadAt, setLeadAt] = useState<Date | null>(null);
  const [pickingSource, setPickingSource] = useState(false);
  const { colors } = useTheme();
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The server names the lead a duplicate number belongs to; offer to open it.
  const [existing, setExisting] = useState<{ id: string; name: string } | null>(null);
  const phoneRef = useRef<TextInput>(null);
  const emailRef = useRef<TextInput>(null);
  const cityRef = useRef<TextInput>(null);

  const errors = validateNewLead(form);
  const set = (key: keyof typeof form) => (value: string) => setForm((prev) => ({ ...prev, [key]: value }));

  const save = async () => {
    setTouched(true);
    if (Object.keys(errors).length) return;
    if (leadAt && leadAt.getTime() > Date.now() + 5 * 60 * 1000) {
      setError("Lead time can't be in the future");
      return;
    }
    setSaving(true);
    setError(null);
    setExisting(null);
    try {
      const lead = await createLead({
        name: form.name.trim(),
        phone: form.phone.replace(/[^\d+]/g, ""),
        email: form.email.trim() || undefined,
        city: form.city.trim() || undefined,
        company: form.company.trim() || undefined,
        projectInterested: form.projectInterested.trim() || undefined,
        sourceChannel: sourceChannel || undefined,
        temperature,
        leadAt: leadAt ? leadAt.toISOString() : undefined,
      });
      if (!lead?._id) return navigation.goBack();
      navigation.replace("Success", {
        title: "Lead added",
        message: `${lead.name} is in your leads${lead.assignedTo?.name ? `, with ${lead.assignedTo.name}` : ""}.`,
        next: { label: "Open the lead", screen: "LeadDetail", params: { leadId: lead._id, name: lead.name } },
      });
    } catch (err) {
      setError(errorMessage(err));
      const existingId = (err as { response?: { data?: { existingLeadId?: string } } })?.response?.data?.existingLeadId;
      if (existingId) setExisting({ id: String(existingId), name: form.name.trim() });
      setSaving(false);
    }
  };

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <Pressable accessibilityRole="button" onPress={save} disabled={saving} hitSlop={8}>
          <Text variant="bodyStrong" color="primary" style={styles.save}>
            {saving ? "Saving…" : "Save"}
          </Text>
        </Pressable>
      ),
    });
  });

  const sourceLabel = SOURCES.find((item) => item.key === sourceChannel)?.label;

  return (
    <View style={[styles.flex, { backgroundColor: colors.surface }]}>
      <Body style={{ backgroundColor: colors.surface }}>
        <Field
          label="Full name *"
          icon="person-outline"
          value={form.name}
          onChangeText={set("name")}
          placeholder="Client's full name"
          autoCapitalize="words"
          returnKeyType="next"
          onSubmitEditing={() => phoneRef.current?.focus()}
          error={touched ? errors.name : undefined}
        />
        <Field
          ref={phoneRef}
          label="Phone *"
          icon="call-outline"
          value={form.phone}
          onChangeText={set("phone")}
          placeholder="10-digit mobile number"
          keyboardType="phone-pad"
          returnKeyType="next"
          onSubmitEditing={() => emailRef.current?.focus()}
          error={touched ? errors.phone : undefined}
        />
        <BrokerPhoneHint phone={form.phone} />
        <Field
          ref={emailRef}
          label="Email"
          icon="mail-outline"
          value={form.email}
          onChangeText={set("email")}
          placeholder="name@example.com"
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="next"
          onSubmitEditing={() => cityRef.current?.focus()}
          error={touched ? errors.email : undefined}
        />
        <Field label="Company" icon="business-outline" value={form.company} onChangeText={set("company")} placeholder="Optional" />
        <View style={styles.group}>
          <Text variant="smallStrong" color="muted" style={styles.label}>
            Requirement
          </Text>
          <Select
            placeholder="What are they looking for?"
            title="Requirement"
            allowClear
            clearLabel="Not sure yet"
            options={REQUIREMENTS.map((item) => ({ key: item, label: item }))}
            value={REQUIREMENTS.includes(form.projectInterested) ? form.projectInterested : ""}
            onChange={set("projectInterested")}
          />
          <Field
            icon="resize-outline"
            value={REQUIREMENTS.includes(form.projectInterested) ? "" : form.projectInterested}
            onChangeText={set("projectInterested")}
            placeholder="Or describe it — seats, area, project"
          />
        </View>
        <Field ref={cityRef} label="City / locality" icon="location-outline" value={form.city} onChangeText={set("city")} placeholder="e.g. Sector 62, Noida" />
        <View style={styles.group}>
          <DateTimeField label="Lead time" icon="time-outline" value={leadAt} onChange={setLeadAt} clearable />
          <Text variant="tiny" color="faint">
            When did this lead come? Leave empty if it came just now.
          </Text>
        </View>
        <View style={styles.group}>
          <Text variant="smallStrong" color="muted" style={styles.label}>
            Source
          </Text>
          <Pressable onPress={() => setPickingSource(true)} style={[styles.select, { backgroundColor: colors.field, borderColor: colors.border }]} accessibilityRole="button">
            <Text variant="body" color={sourceLabel ? colors.text : colors.textFaint} style={styles.selectText}>
              {sourceLabel || "Where did it come from?"}
            </Text>
            <Icon name="chevron-down" size={15} color={colors.textFaint} />
          </Pressable>
        </View>
        <View style={styles.group}>
          <Text variant="smallStrong" color="muted" style={styles.label}>
            How warm is it?
          </Text>
          <Select
            title="How warm is it?"
            options={TEMPERATURES.map((item) => ({ key: item.key, label: item.label, dot: item.key === "HOT" ? colors.danger : item.key === "WARM" ? colors.warning : colors.primary }))}
            value={temperature}
            onChange={setTemperature}
          />
        </View>
        <InlineError message={error} />
        {existing ? (
          <Button label="Open the existing lead" icon="open-outline" variant="secondary" onPress={() => navigation.replace("LeadDetail", { leadId: existing.id })} />
        ) : null}
      </Body>
      <PickerSheet
        visible={pickingSource}
        title="Source"
        items={SOURCES.map((item) => ({ key: item.key, label: item.label }))}
        selected={sourceChannel}
        onPick={(key) => {
          setSourceChannel(key);
          setPickingSource(false);
        }}
        onClose={() => setPickingSource(false)}
      />
    </View>
  );
};

const REQUIREMENTS = ["Private cabin", "Managed office", "Coworking", "Bare shell", "Virtual office"];

const styles = StyleSheet.create({
  flex: { flex: 1 },
  save: { fontFamily: "PlusJakartaSans_800ExtraBold" },
  group: { gap: 6 },
  label: { fontSize: 11.5 },
  select: { height: 46, borderRadius: 13, borderWidth: 1, paddingHorizontal: 13, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  selectText: { fontFamily: "PlusJakartaSans_500Medium" },
});
