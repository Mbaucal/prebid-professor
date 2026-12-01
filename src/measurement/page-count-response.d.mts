import type {PageCountDetail,PageCountCollectionListing} from '../../worker/experiments/ab-page-count-contracts.mjs';
export function verifiedPageCountDetail(value:unknown,scope:{collectionId:string;versionId:string;site?:string;experimentId?:string}):value is PageCountDetail;
export function verifiedPageCountListing(value:unknown,site:string):value is PageCountCollectionListing;
