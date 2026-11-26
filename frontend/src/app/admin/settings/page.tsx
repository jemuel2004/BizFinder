import { redirect } from "next/navigation";
import { getMe } from "@/lib/access";
import { settingsSections } from "@/lib/settings-nav";

/** Opens the first settings page this role may use, or My account when it has none. */
export default async function SettingsIndex() {
  const me = await getMe();
  redirect(settingsSections(me.role)[0]?.items[0]?.href ?? "/admin/settings/account");
}
