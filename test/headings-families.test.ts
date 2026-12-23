import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractRequirements } from '../src/extract.js';
import { segment } from '../src/segment.js';
import { familyOf, headNounFamily } from '../src/families.js';

test('heading variants after ABOUT US and multi-industry job families', () => {
  const segs = segment(
    'ABOUT US\nWe move regional cargo.\nA DAY IN LIFE\n• Coordinate customs declarations.\nJob Description (JD)\n• Handle daily filings.\nJob Requirements (JR)\n• At least 2 years experience.\nThe part you will play\n• Track shipments.',
  );
  assert.equal(segs.find((s) => s.text.includes('customs declarations'))?.kind, 'duty');
  assert.equal(segs.find((s) => s.text.includes('daily filings'))?.kind, 'duty');
  assert.equal(segs.find((s) => s.text.includes('2 years experience'))?.kind, 'req');
  assert.equal(segs.find((s) => s.text.includes('Track shipments'))?.kind, 'duty');

  const extracted = extractRequirements({
    description: 'ABOUT US\nCompany summary.\nA DAY IN LIFE\n• Proficient in Microsoft Excel for shipment logs.',
  });
  assert.ok(extracted.r.some((r) => r.id === 'skill:microsoft-excel' && r.s === 'r'));

  assert.equal(familyOf('Officer, Customs (Contract)'), 'forklift / warehouse');
  assert.equal(familyOf('Supply Chain Specialist'), 'forklift / warehouse');
  assert.equal(familyOf('Project Logistics Coordinator'), 'forklift / warehouse');
  assert.equal(familyOf('Officer, Ground Operations (Contract)'), 'forklift / warehouse');
  assert.equal(familyOf('Flight Operation Assistant'), 'forklift / warehouse');
  assert.equal(familyOf('Freight Logistics Administrator'), 'HR / admin');
  assert.equal(familyOf('Telecollector Debt Recovery Officer'), 'finance / accounting');
  assert.equal(familyOf('Cash Management Analyst (Junior)'), 'finance / accounting');
  assert.equal(familyOf('Customer Assistant'), 'customer service');
  assert.equal(familyOf('Associate Lab Tech-Chemistry'), 'healthcare');
  assert.equal(familyOf('Workshop Service Coordinator'), 'production / factory');
  assert.equal(familyOf('Praktikal Teknologi Penyejukan dan Penyaman Udara'), 'construction / trades');
  assert.equal(familyOf('Consultant I, Sys Support'), 'tech / software / data');
});

test('headNounFamily and tightened toxic regexes stop modifier collisions', () => {
  assert.equal(headNounFamily('Preschool Cleaner'), 'hospitality / cleaning / security');
  assert.equal(headNounFamily('Clinic Admin Assistant'), 'HR / admin');
  assert.equal(headNounFamily('Medical Sales Representative'), 'sales / marketing');
  assert.equal(headNounFamily('CNC Machine Operator (Medical)'), 'production / factory');
  assert.equal(headNounFamily('Safety and Health Officer'), 'construction / trades');
  assert.equal(headNounFamily('Aircraft Maintenance Engineer'), 'engineering (non-software)');
  assert.equal(headNounFamily('Marine Superintendent'), 'engineering (non-software)');
  assert.equal(headNounFamily('Pekerja Restoran'), 'F&B / kitchen');
  assert.equal(headNounFamily('Pekerja Ladang'), 'agriculture');
  assert.equal(headNounFamily('Data Entry Clerk'), 'HR / admin');
  assert.equal(familyOf('CNC Programmer'), 'production / factory');
  assert.equal(familyOf('Data Entry Assistant'), 'HR / admin');
  assert.equal(familyOf('Safety & Health Officer'), 'construction / trades');
  assert.equal(familyOf('Marine Superintendent'), 'engineering (non-software)');
  assert.equal(familyOf('Aircraft Maintenance Engineer'), 'engineering (non-software)');
  assert.equal(familyOf('Waste Collection Driver'), 'driver / delivery');
  assert.notEqual(familyOf('Freshwater Fish Hatchery & Nurse'), 'healthcare');
  assert.notEqual(familyOf('Fish Nursery Worker'), 'healthcare');
  assert.equal(familyOf('Registered Nurse'), 'healthcare');
  assert.equal(familyOf('Channel Manager (SMB)'), 'sales / marketing');
  assert.equal(familyOf('Sales Coordinator'), 'sales / marketing');
  assert.equal(familyOf('Ads Assessor'), 'sales / marketing');
  assert.equal(familyOf('日本語カスタマーサポート'), 'customer service');
  assert.equal(familyOf('営業担当'), 'sales / marketing');
  assert.equal(familyOf('ソフトウェアエンジニア'), 'tech / software / data');
});

test('tailors, butchers and gardeners are not building trades', () => {
  for (const t of ['Tailor', 'Tukang Jahit', 'Sewing Operator', '裁缝']) assert.equal(familyOf(t), 'production / factory', t);
  assert.equal(familyOf('Butcher'), 'F&B / kitchen');
  assert.equal(familyOf('Tukang Masak'), 'F&B / kitchen');
  assert.equal(familyOf('Tukang Kebun'), 'agriculture');
  assert.equal(familyOf('Tukang Paip'), 'construction / trades');
});
