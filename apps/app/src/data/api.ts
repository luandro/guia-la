import type { ApiClient } from "@guia-la/api-client";
import type {
  BoatData,
  BoatProvenanceData,
  BoatRouteData,
  BoatScheduleListData,
} from "@guia-la/contracts";

export function getApiClient(): ApiClient | null {
  return null;
}

export function hasApi(): boolean {
  return false;
}

export async function readNextBoats(): Promise<BoatData | BoatProvenanceData> {
  throw new Error("not implemented");
}

export async function readBoatSchedules(): Promise<BoatScheduleListData> {
  throw new Error("not implemented");
}

export async function readBoatRoute(_routeId: string): Promise<BoatRouteData> {
  throw new Error("not implemented");
}
