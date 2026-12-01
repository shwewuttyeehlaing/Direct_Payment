import { ArrowRight, CircleUser, BadgeCheck, UserRoundCog } from 'lucide-react'

/* Approval route drawn left-to-right: Requester → step boxes → Paid.
   route = result of routeFor(); compareSteps (optional) = another route's steps, to mark added / changed approvers.
   Used by the New request form and the Sample approval routes page. */
const cleanRole = (role) => role.replace(' (not in rule files)', '')
const isSampleStep = (s, source) => source === 'sample' || /not in rule files/.test(s.role)

export default function RouteFlow({ route, compareSteps }) {
  const changed = (s) => compareSteps && !compareSteps.some((b) => cleanRole(b.role) === cleanRole(s.role) && b.approverName === s.approverName)
  return (
    <div className="route-flow">
      <div className="flow">
        <div className="flow-step ends"><CircleUser size={18} /><b>Requester</b></div>
        {route.steps.map((s) => (
          <div key={s.stepNo} className="flow-pair">
            <ArrowRight size={16} className="flow-arrow" />
            <div className={`flow-step ${changed(s) ? 'changed' : ''} ${isSampleStep(s, route.source) ? 'sample' : ''}`}>
              <span className="flow-no">{s.stepNo}</span>
              <small className="flow-role">{cleanRole(s.role)}</small>
              <b>{s.approverName}</b>
              {s.temp && <small className="flow-temp"><UserRoundCog size={12} />away → {s.temp}</small>}
              {isSampleStep(s, route.source) && <small className="flow-tag">sample name</small>}
              {changed(s) && <small className="flow-tag new">{compareSteps.some((b) => cleanRole(b.role) === cleanRole(s.role)) ? 'different person' : 'added step'}</small>}
            </div>
          </div>
        ))}
        <div className="flow-pair end">
          <ArrowRight size={16} className="flow-arrow" />
          <div className="flow-step ends done"><BadgeCheck size={18} /><b>Paid</b></div>
        </div>
      </div>
    </div>
  )
}
