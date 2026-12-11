/**
 * The one rule for "this executor may look at this project": they have a task in it, or the admin
 * linked them to it (project_partners). `project` and `partner` are SQL expressions (a column or a
 * $n placeholder). Who sees which tasks is a different, narrower rule (only their own).
 */
export const partnerSeesProjectSql = (project: string, partner: string) =>
  `(EXISTS (SELECT 1 FROM activities spa WHERE spa.project_id = ${project} AND spa.deleted_at IS NULL
                                          AND spa.partner_id = ${partner})
    OR EXISTS (SELECT 1 FROM project_partners spp WHERE spp.project_id = ${project}
                                                    AND spp.partner_id = ${partner}))`;
