import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'
const jsonError = (message: string, status: number) => NextResponse.json({ error: message }, { status, headers: { 'Cache-Control': 'no-store' } })
const scalar = (value: unknown, max: number) => typeof value === 'string' && value.trim().length <= max ? value.trim() : null
const stringList = (value: unknown, maxItems: number, maxLength: number) => Array.isArray(value) && value.length <= maxItems && value.every(item => typeof item === 'string' && item.trim().length > 0 && item.trim().length <= maxLength) ? [...new Set(value.map(item => (item as string).trim()))] : null
const httpsUrl = (value:string) => { try { return new URL(value).protocol==='https:' } catch { return false } }

async function readBody(request: Request) {
  if (request.headers.get('origin') !== new URL(request.url).origin) return null
  const text = await request.text()
  if (text.length > 20_000) return null
  try {
    const value: unknown = JSON.parse(text)
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
  } catch { return null }
}

export async function GET(request: Request) {
  const url = new URL(request.url)
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  const requestedMode=url.searchParams.get('mode')
  if(requestedMode==='reviews'){
    const creatorId=url.searchParams.get('creator_id')
    if(!creatorId||!/^[0-9a-f-]{36}$/i.test(creatorId))return jsonError('Choose a creator.',400)
    const {data,count,error}=await supabase.from('creator_reviews').select('id,rating,body,creator_response,created_at',{count:'exact'}).eq('creator_id',creatorId).eq('is_hidden',false).order('created_at',{ascending:false}).limit(50)
    if(error)return jsonError('Creator reviews are unavailable.',503)
    return NextResponse.json({reviews:data??[],total:count??0},{headers:{'Cache-Control':'no-store'}})
  }
  const mode = requestedMode === 'services' ? 'services' : 'creators'
  const page = Math.min(Math.max(Number(url.searchParams.get('page') || 1), 1), 10000)
  const pageSize = Math.min(Math.max(Number(url.searchParams.get('pageSize') || 12), 1), 30)
  const query = (url.searchParams.get('q') || '').trim().slice(0, 100)
  const category = (url.searchParams.get('category') || '').trim().slice(0, 80)
  const skill = (url.searchParams.get('skill') || '').trim().slice(0, 80)
  const location = (url.searchParams.get('location') || '').trim().slice(0, 100)
  const availability = url.searchParams.get('availability')
  const validAvailability = availability && ['open','limited','unavailable'].includes(availability) ? availability : null
  const from = (page - 1) * pageSize
  if (mode === 'services') {
    let listingQuery = supabase.from('creator_service_listings').select('id,creator_id,title,category,description,image_urls,currency,starting_price_minor,delivery_days,packages,created_at', { count: 'exact' }).eq('is_published', true).order('created_at', { ascending: false }).range(from, from + pageSize - 1)
    if (category) listingQuery = listingQuery.eq('category', category)
    if (query) listingQuery = listingQuery.ilike('title', `%${query.replace(/[%_,]/g, '')}%`)
    const { data, count, error } = await listingQuery
    if (error) return jsonError('Service listings are unavailable. Apply the marketplace migration first.', 503)
    const ownerIds=[...new Set((data??[]).map(listing=>listing.creator_id))]
    const {data:owners}=ownerIds.length?await supabase.from('creator_marketplace_profiles').select('creator_id,display_name,username').eq('is_public',true).in('creator_id',ownerIds):{data:[]}
    const ownerMap=new Map((owners??[]).map(owner=>[owner.creator_id,owner]))
    const results=(data??[]).map(listing=>({...listing,creator_profile:ownerMap.get(listing.creator_id)??null}))
    return NextResponse.json({ mode, results, total: count ?? 0, page, pageSize }, { headers: { 'Cache-Control': 'no-store' } })
  }

  let profileQuery = supabase.from('creator_marketplace_profiles').select('creator_id,display_name,username,bio,location,categories,skills,services,interests,portfolio_urls,social_links,availability,updated_at,is_public', { count: 'exact' }).eq('is_public', true).order('updated_at', { ascending: false }).range(from, from + pageSize - 1)
  if (category) profileQuery = profileQuery.contains('categories', [category])
  if (skill) profileQuery = profileQuery.contains('skills', [skill])
  if (location) profileQuery = profileQuery.ilike('location', `%${location.replace(/[%_,]/g, '')}%`)
  if (validAvailability) profileQuery = profileQuery.eq('availability', validAvailability)
  const [primary, byName, byUsername] = await Promise.all([
    profileQuery,
    query ? supabase.from('creator_marketplace_profiles').select('creator_id,display_name,username,bio,location,categories,skills,services,interests,portfolio_urls,social_links,availability,updated_at,is_public').eq('is_public', true).ilike('display_name', `%${query.replace(/[%_,]/g, '')}%`).limit(60) : Promise.resolve({ data: [], error: null }),
    query ? supabase.from('creator_marketplace_profiles').select('creator_id,display_name,username,bio,location,categories,skills,services,interests,portfolio_urls,social_links,availability,updated_at,is_public').eq('is_public', true).ilike('username', `%${query.replace(/[%_,]/g, '')}%`).limit(60) : Promise.resolve({ data: [], error: null }),
  ])
  if (primary.error) return jsonError('Creator directory is unavailable. Apply the marketplace migration first.', 503)
  let results = primary.data ?? []
  let total = primary.count ?? 0
  if (query) {
    const unique = new Map([...results, ...(byName.data ?? []), ...(byUsername.data ?? [])].map(profile => [profile.creator_id, profile]))
    const filtered = [...unique.values()].filter(profile => (!category || profile.categories.includes(category)) && (!skill || profile.skills.some((item:string)=>item.toLowerCase()===skill.toLowerCase())) && (!location || profile.location?.toLowerCase().includes(location.toLowerCase())) && (!validAvailability || profile.availability===validAvailability)).sort((a, b) => a.display_name.localeCompare(b.display_name))
    results = filtered.slice(from, from + pageSize)
    total = filtered.length
  }

  const [serviceResult, collaborationResult, requestResult, conversationResult, ownProfileResult] = user ? await Promise.all([
    supabase.from('creator_service_listings').select('id,creator_id,title,category,description,image_urls,currency,starting_price_minor,delivery_days,packages,created_at,is_published').eq('creator_id', user.id).order('updated_at', { ascending: false }).limit(100),
    supabase.from('creator_collaborations').select('id,requester_id,recipient_id,collaboration_type,title,description,objectives,deadline,deliverables,status,created_at,updated_at').or(`requester_id.eq.${user.id},recipient_id.eq.${user.id}`).order('updated_at', { ascending: false }).limit(100),
    supabase.from('creator_service_requests').select('id,listing_id,buyer_id,creator_id,message,quote_minor,quote_currency,status,created_at,updated_at').or(`buyer_id.eq.${user.id},creator_id.eq.${user.id}`).order('updated_at', { ascending: false }).limit(100),
    supabase.from('creator_conversations').select('id,participant_a,participant_b,updated_at').or(`participant_a.eq.${user.id},participant_b.eq.${user.id}`).order('updated_at', { ascending: false }).limit(100),
    supabase.from('creator_marketplace_profiles').select('creator_id,display_name,username,bio,location,categories,skills,services,interests,portfolio_urls,social_links,availability,is_public').eq('creator_id', user.id).maybeSingle(),
  ]) : [null,null,null,null,null]
  const privateError = [serviceResult,collaborationResult,requestResult,conversationResult].some(result => result && result.error)
  return NextResponse.json({ mode, results, total, page, pageSize, ...(user ? { workspace: { userId:user.id, services: serviceResult?.data ?? [], collaborations: collaborationResult?.data ?? [], serviceRequests: requestResult?.data ?? [], conversations: conversationResult?.data ?? [], profile: ownProfileResult?.data ?? null }, ...(privateError ? { workspaceWarning: true } : {}) } : {}) }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(request: Request) {
  const body = await readBody(request)
  if (!body || typeof body.action !== 'string') return jsonError('Invalid request.', 400)
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return jsonError('Authentication required.', 401)

  if (body.action === 'saveProfile') {
    const displayName = scalar(body.display_name, 100)
    const username = scalar(body.username, 40)
    const bio = scalar(body.bio, 3000)
    const location = body.location === null || body.location === '' ? null : scalar(body.location, 120)
    const categories = stringList(body.categories, 20, 80)
    const skills = stringList(body.skills, 40, 80)
    const services = stringList(body.services, 20, 80)
    const interests = stringList(body.interests, 20, 80)
    const portfolioUrls = stringList(body.portfolio_urls, 20, 2048)
    const socialLinks = body.social_links && typeof body.social_links === 'object' && !Array.isArray(body.social_links) ? body.social_links as Record<string, unknown> : null
    const availability = body.availability
    if (!displayName || !username || !/^[a-zA-Z0-9_-]{2,40}$/.test(username) || bio === null || (body.location != null && body.location !== '' && location === null) || !categories || !skills || !services || !interests || !portfolioUrls || !portfolioUrls.every(httpsUrl) || !socialLinks || JSON.stringify(socialLinks).length > 3000 || !['open','limited','unavailable'].includes(String(availability)) || typeof body.is_public !== 'boolean') return jsonError('Review your profile fields and try again.', 400)
    for (const value of Object.values(socialLinks)) if (typeof value !== 'string' || value.length > 2048 || !httpsUrl(value)) return jsonError('Social links must be HTTPS URLs.', 400)
    const { data, error } = await supabase.from('creator_marketplace_profiles').upsert({ creator_id: user.id, display_name: displayName, username, bio, location, categories, skills, services, interests, portfolio_urls: portfolioUrls, social_links: socialLinks, availability, is_public: body.is_public, updated_at: new Date().toISOString() }).select('creator_id,username,is_public').single()
    if (error) return jsonError('Profile could not be saved. The username may already be taken.', 409)
    return NextResponse.json({ profile: data }, { status: 200 })
  }

  if (body.action === 'createCollaboration') {
    const recipientId = scalar(body.recipient_id, 64)
    const type = body.collaboration_type
    const title = scalar(body.title, 160)
    const description = scalar(body.description, 6000)
    const objectives = scalar(body.objectives ?? '', 3000)
    const deliverables = Array.isArray(body.deliverables) && body.deliverables.length <= 30 ? body.deliverables : null
    const deadline = body.deadline === null || body.deadline === '' ? null : typeof body.deadline === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.deadline) && body.deadline >= new Date().toISOString().slice(0,10) ? body.deadline : undefined
    if (!recipientId || !['cross_promotion','joint_products','content_production','marketing','business_partnership'].includes(String(type)) || !title || !description || objectives === null || !deliverables || deadline === undefined || deliverables.some(item => typeof item !== 'string' || item.length > 300)) return jsonError('Complete the collaboration request fields.', 400)
    const { data, error } = await supabase.rpc('creator_marketplace_create_collaboration', { p_recipient: recipientId, p_type: type, p_title: title, p_description: description, p_objectives: objectives, p_deadline: deadline, p_deliverables: deliverables })
    if (error) return jsonError('Collaboration request could not be sent.', 409)
    return NextResponse.json({ id: data }, { status: 201 })
  }

  if (body.action === 'transitionCollaboration') {
    const id = scalar(body.id, 64)
    const action = body.transition
    if (!id || !['accept','reject','withdraw','start','complete','cancel'].includes(String(action))) return jsonError('Invalid collaboration action.', 400)
    const { error } = await supabase.rpc('creator_marketplace_transition_collaboration', { p_id: id, p_action: action })
    if (error) return jsonError('That collaboration cannot make this transition.', 409)
    return NextResponse.json({ ok: true })
  }

  if (body.action === 'createService') {
    const title = scalar(body.title,160), category = scalar(body.category,80), description = scalar(body.description,6000)
    const price = body.starting_price_minor, delivery = body.delivery_days
    const images = stringList(body.image_urls ?? [],10,2048)
    const packages = Array.isArray(body.packages) && body.packages.length <= 10 ? body.packages : null
    if (!title || !category || !description || !Number.isSafeInteger(price) || Number(price) < 0 || !Number.isInteger(delivery) || Number(delivery) < 1 || Number(delivery) > 365 || !images || !images.every(httpsUrl) || !packages || typeof body.is_published !== 'boolean' || !/^[A-Z]{3}$/.test(String(body.currency))) return jsonError('Review the service listing fields.',400)
    const { data, error } = await supabase.from('creator_service_listings').insert({ creator_id:user.id,title,category,description,starting_price_minor:price,delivery_days:delivery,image_urls:images,packages,currency:body.currency,is_published:body.is_published }).select('id,title,is_published').single()
    if (error) return jsonError('Service listing could not be created.',409)
    return NextResponse.json({ listing:data },{status:201})
  }

  if (body.action === 'enquireService') {
    const listingId = scalar(body.listing_id,64), message = scalar(body.message,4000)
    if (!listingId || !message) return jsonError('Write a short enquiry first.',400)
    const { data,error } = await supabase.rpc('creator_marketplace_create_service_request',{p_listing_id:listingId,p_message:message})
    if (error) return jsonError('That service cannot receive an enquiry right now.',409)
    return NextResponse.json({id:data},{status:201})
  }

  if (body.action === 'transitionServiceRequest') {
    const id=scalar(body.id,64), transition=body.transition
    const quote=body.quote_minor
    if (!id || !['quote','accept','reject','cancel','start','complete'].includes(String(transition)) || (transition==='quote' && (!Number.isSafeInteger(quote) || Number(quote)<0))) return jsonError('Invalid service request update.',400)
    let quoteCurrency:string|null=null
    if(transition==='quote'){
      const {data:requestRow,error:requestError}=await supabase.from('creator_service_requests').select('listing_id,creator_id').eq('id',id).maybeSingle()
      if(requestError||!requestRow||requestRow.creator_id!==user.id)return jsonError('Service request unavailable.',404)
      const {data:listing,error:listingError}=await supabase.from('creator_service_listings').select('currency').eq('id',requestRow.listing_id).maybeSingle()
      if(listingError||!listing)return jsonError('Service listing unavailable.',404)
      quoteCurrency=listing.currency
    }
    const { error }=await supabase.rpc('creator_marketplace_transition_service_request',{p_id:id,p_action:transition,p_quote_minor:transition==='quote'?quote:null,p_quote_currency:transition==='quote'?quoteCurrency:null})
    if(error) return jsonError('That service request cannot make this transition.',409)
    return NextResponse.json({ok:true})
  }

  if (body.action === 'writeReview') {
    const target=scalar(body.creator_id,64), reviewBody=scalar(body.body,3000), rating=body.rating
    if(!target || !reviewBody || !Number.isInteger(rating) || Number(rating)<1 || Number(rating)>5) return jsonError('A review needs a rating and written feedback.',400)
    const collaborationId=body.collaboration_id===null?null:scalar(body.collaboration_id,64)
    const serviceRequestId=body.service_request_id===null?null:scalar(body.service_request_id,64)
    if(Boolean(collaborationId)===Boolean(serviceRequestId)) return jsonError('Choose exactly one completed collaboration or service.',400)
    const {data,error}=await supabase.from('creator_reviews').insert({reviewer_id:user.id,creator_id:target,collaboration_id:collaborationId,service_request_id:serviceRequestId,rating,body:reviewBody}).select('id').single()
    if(error) return jsonError('A review can only be posted once for a verified completed engagement.',409)
    return NextResponse.json({id:data.id},{status:201})
  }

  if (body.action === 'report') {
    const reason=scalar(body.reason,1000)
    const target=scalar(body.reported_user_id,64), listing=scalar(body.listing_id,64), review=scalar(body.review_id,64)
    if(!reason || [target,listing,review].filter(Boolean).length!==1) return jsonError('Select one item and explain the report.',400)
    const {data,error}=await supabase.from('creator_marketplace_reports').insert({reporter_id:user.id,reported_user_id:target,listing_id:listing,review_id:review,reason}).select('id').single()
    if(error) return jsonError('The report could not be submitted.',409)
    return NextResponse.json({id:data.id},{status:201})
  }

  if (body.action === 'block') {
    const blocked=scalar(body.user_id,64)
    if(!blocked || blocked===user.id) return jsonError('Choose another creator to block.',400)
    const {error}=await supabase.from('creator_user_blocks').upsert({blocker_id:user.id,blocked_id:blocked},{onConflict:'blocker_id,blocked_id'})
    if(error) return jsonError('The block could not be saved.',409)
    return NextResponse.json({ok:true})
  }
  return jsonError('Unsupported action.',400)
}
