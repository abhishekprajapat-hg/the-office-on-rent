import React, { useLayoutEffect, useState } from "react";
import { useNavigation } from "@react-navigation/native";
import { Body, Segmented, Text } from "../../ui";
import { TeamPerformance } from "../performance/PerformanceScreen";
import { ReportsScreen } from "./ReportsScreen";

/*
 * Reports - management reporting (change request 4, 9 Dec 2026; web:
 * modules/reports/ReportsHub.jsx). Daily Reports is what people enter each
 * day; Reports is what management reads: team performance (targets, tasks,
 * attendance - moved here from Performance) and sales analytics.
 */
type View = "team" | "sales";

export const ReportsHubScreen = () => {
  const navigation = useNavigation();
  const [view, setView] = useState<View>("team");

  // The sales view puts an export button in the header; the team view has none.
  useLayoutEffect(() => {
    if (view === "team") navigation.setOptions({ headerRight: undefined });
  }, [navigation, view]);

  const switcher = (
    <>
      <Segmented<View>
        options={[
          { key: "team", label: "Team performance" },
          { key: "sales", label: "Sales analytics" },
        ]}
        value={view}
        onChange={setView}
      />
      <Text variant="small" color="muted">
        {view === "team"
          ? "Monthly score from targets, tasks, attendance and punctuality. Daily activity people enter is in Daily Reports."
          : "Leads, sources, conversions and where leads are lost."}
      </Text>
    </>
  );

  if (view === "sales") return <ReportsScreen topSlot={switcher} />;
  return (
    <Body>
      {switcher}
      <TeamPerformance />
    </Body>
  );
};
