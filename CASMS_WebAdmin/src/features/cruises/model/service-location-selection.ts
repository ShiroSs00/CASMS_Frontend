export type ServiceChoice={id:string;name:string;type:string;capacity:number|null;requiredStaff:number|null;createdAt:string|null}
export type ProposalDraft=ServiceChoice & {deckId:string;note:string}
/** Selection is independent of the visible results page and newly selected services appear first. */
export function addProposalSelection(selected:ProposalDraft[],service:ServiceChoice):ProposalDraft[]{
  return selected.some(item=>item.id===service.id)?selected:[{...service,deckId:'',note:''},...selected]
}
