/** External look-up links for a lead: govt registries for the company, live maps for the roof.
 * All links open in the customer's own account/browser session, so the "current map"
 * view is whatever imagery their Google/Bing account serves today (it can be newer
 * than the dated imagery record stored against the roof). */

export type VerifyLink = { label: string; href: string; note?: string };

const q = (s: string) => encodeURIComponent(s);

export function companyLinks(l: {
  enterprise_name?: string | null;
  mca_cin?: string | null;
  pincode: string;
  address?: string | null;
}): VerifyLink[] {
  const links: VerifyLink[] = [];
  const name = (l.enterprise_name || '').trim();
  if (l.mca_cin) {
    links.push({
      label: `MCA master data · ${l.mca_cin}`,
      href: `https://www.zaubacorp.com/company/${q(l.mca_cin)}`,
      note: 'Company master data mirror (CIN lookup)',
    });
    links.push({
      label: 'MCA company master dataset (data.gov.in)',
      href: 'https://data.gov.in/catalog/company-master-data',
      note: 'Source our MCA extract comes from — search the CIN here',
    });
  } else if (name) {
    links.push({
      label: 'MCA company name search',
      href: `https://www.zaubacorp.com/companysearchresults/${q(name)}`,
      note: 'No CIN matched — check the name on the MCA mirror',
    });
  }
  if (name) {
    links.push({
      label: 'Udyam verification portal',
      href: 'https://udyamregistration.gov.in/Udyam_Verify.aspx',
      note: 'Govt site — enter the enterprise name to confirm the Udyam record',
    });
    links.push({
      label: 'GST taxpayer search',
      href: 'https://services.gst.gov.in/services/searchtp',
      note: 'Govt site — search by legal/trade name',
    });
    links.push({
      label: `Google Maps · ${name}`,
      href: `https://www.google.com/maps/search/?api=1&query=${q(`${name} ${l.pincode}`)}`,
      note: 'Opens in your Google account',
    });
  }
  return links;
}

export function roofLinks(lat: number, lng: number): VerifyLink[] {
  const maps = `https://www.google.com/maps/@${lat},${lng},120m/data=!3m1!1e3`;
  return [
    {
      label: 'Current satellite view (your Google account)',
      href: maps,
      note: 'Live imagery — capture date can be newer than our dated record',
    },
    {
      label: 'Current aerial view (Bing, your session)',
      href: `https://www.bing.com/maps?cp=${lat}~${lng}&lvl=19&style=a`,
    },
    {
      label: 'OpenStreetMap (current, your session)',
      href: `https://www.openstreetmap.org/#map=19/${lat}/${lng}`,
    },
  ];
}
