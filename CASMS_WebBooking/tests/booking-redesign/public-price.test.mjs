import '../helpers/booking-loader.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {MemoryRouter} from 'react-router'
import {PublicCruisePackages} from '../../src/features/booking/components/PublicCruisePackages.tsx'
import {comparableLowest,experiencePrice,publicPrice} from '../../src/features/booking/model/public-pricing.ts'

const offer=(amount,currencyCode='VND',id='offer')=>({currencyCode,selection:{offerId:id,amount,cabinType:'STANDARD',templateName:'Gói đang mở bán',physicalCabinIds:[],benefits:[]}})
function render(offers){return renderToStaticMarkup(createElement(MemoryRouter,{},createElement(PublicCruisePackages,{query:{data:{offers},loading:false,error:null,retry(){}},bookingUrl:'/booking/new'})))}

test('public offer cards preserve exact decimal snapshot, currency and offer CTA',()=>{
 const html=render([offer('999999999999999999'),offer('1000.5678','USD','foreign')])
 assert(html.includes('999.999.999.999.999.999 VND'))
 assert(html.includes('1.000,5678 USD'))
 assert(!html.includes('1.000.000.000.000.000.000 VND'))
 assert(html.includes('offerId=foreign'))
 assert(html.includes('/ người'))
})

test('lowest-price badge never compares amounts in different currencies',()=>{
 assert(!render([offer('100','USD'),offer('200','VND','vnd')]).includes('Giá tốt nhất'))
 const html=render([offer('9007199254740993'),offer('9007199254740992','VND','lower')])
 assert.equal((html.match(/Giá tốt nhất/g)??[]).length,1)
 assert.equal(comparableLowest([offer('100','USD'),offer('200','VND')]),undefined)
})

test('unknown or invalid price is not presented as free, zero or an invented currency',()=>{
 for(const amount of [null,undefined,'garbage','-1','1.23456',Number.NaN])assert.equal(publicPrice(amount,'VND'),'Chưa công bố giá')
 assert.equal(publicPrice('0','VND'),'0 VND')
 assert.equal(publicPrice('1000.5678','USD'),'1.000,5678 USD')
 assert.equal(publicPrice('500000.0000','VND'),'500.000 VND')
 assert.equal(publicPrice('500000',''),'Chưa công bố giá')
})

test('public experiences preserve source currency and do not infer package inclusion or free price',()=>{
 assert.equal(experiencePrice(null,'VND'),'Chưa công bố giá')
 assert.equal(experiencePrice(0,'USD'),'0 USD')
 assert.equal(experiencePrice(1000.5678,'USD'),'1.000,5678 USD')
 assert.equal(experiencePrice(500000,'VND'),'500.000 VND')
 assert.equal(experiencePrice(500000,''),'Chưa công bố giá')
})
