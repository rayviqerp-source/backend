/**
 * Seeds the repair module with the demo network.
 *
 * Mirrors the frontend demo dataset (`frontend/lib/seed.ts`) so the API and
 * the client-side demo store describe the same companies and customers.
 *
 *   npm run seed
 */
import { connectDb, disconnectDb } from "../src/config/db.js";
import { Customer } from "../src/models/customer.model.js";
import { ServicePartner } from "../src/models/servicePartner.model.js";
import { RepairRequest } from "../src/models/repairRequest.model.js";

const partners = [
  {
    partnerId: "SP-01",
    name: "Sunce Renewable",
    contactName: "Neha Verma",
    phone: "+91 94140 22002",
    email: "neha@sunce.example",
    city: "Jaipur",
    state: "Rajasthan",
    status: "active",
    rating: 4.6,
    since: "2026-04-05",
    repairSpecialities: ["String inverter", "Hybrid inverter", "Pump inverter"],
    brandsServiced: ["Voltrix", "Helios", "Luminous"],
    serviceModes: ["on_site", "workshop"],
    avgTurnaround: "24–48 hrs",
    jobsCompleted: 184,
    image: "/vendors/sunce.png.jpeg",
  },
  {
    partnerId: "SP-02",
    name: "Aurawatt",
    contactName: "Ramesh Solanki",
    phone: "+91 94270 33002",
    email: "ramesh@aurawatt.example",
    city: "Udaipur",
    state: "Rajasthan",
    status: "active",
    rating: 4.3,
    since: "2026-05-11",
    repairSpecialities: ["Central inverter", "String inverter"],
    brandsServiced: ["Voltrix", "SunArc", "Tata Power"],
    serviceModes: ["on_site", "remote"],
    avgTurnaround: "48–72 hrs",
    jobsCompleted: 97,
    image: "/vendors/aurawatt.png.jpeg",
  },
  {
    partnerId: "SP-03",
    name: "Vetri Power",
    contactName: "Farida Merchant",
    phone: "+91 94230 44002",
    email: "farida@vetripower.example",
    city: "Pune",
    state: "Maharashtra",
    status: "active",
    rating: 4.1,
    since: "2026-07-01",
    repairSpecialities: ["Micro inverter", "Hybrid inverter", "String inverter"],
    brandsServiced: ["Helios", "SolarEdge", "Fronius", "SMA"],
    serviceModes: ["on_site", "workshop", "remote"],
    avgTurnaround: "2–4 days",
    jobsCompleted: 61,
    image: "/vendors/vetri.png.jpeg",
  },
];

const customers = [
  {
    customerId: "CUS-001",
    name: "Rajasthan Agro Foods Pvt Ltd",
    phone: "+91 98870 51001",
    email: "ops@ragro.example",
    company: "Rajasthan Agro Foods",
    type: "end_customer",
    city: "Jaipur",
    state: "Rajasthan",
    pincode: "302013",
  },
  {
    customerId: "CUS-004",
    name: "Marudhar Textiles",
    phone: "+91 98870 51004",
    email: "maint@marudhar.example",
    company: "Marudhar Textiles",
    type: "end_customer",
    city: "Ajmer",
    state: "Rajasthan",
    pincode: "305001",
  },
  {
    customerId: "CUS-005",
    name: "Sunwise Retail Chain",
    phone: "+91 98870 51005",
    email: "facilities@sunwise.example",
    company: "Sunwise Retail",
    type: "dealer",
    city: "Ahmedabad",
    state: "Gujarat",
    pincode: "380015",
  },
  {
    customerId: "CUS-009",
    name: "Rajasthan Coolers Pvt Ltd",
    phone: "+91 98870 51009",
    email: "admin@rajcoolers.example",
    company: "Rajasthan Coolers",
    type: "end_customer",
    city: "Alwar",
    state: "Rajasthan",
    pincode: "301001",
  },
  {
    customerId: "CUS-010",
    name: "AquaPure Bottling",
    phone: "+91 98870 51010",
    email: "utilities@aquapure.example",
    company: "AquaPure Bottling",
    type: "end_customer",
    city: "Kota",
    state: "Rajasthan",
    pincode: "324005",
  },
];

const requests = [
  {
    requestId: "RPR-SEED-002",
    ref: "RPR-2026-0002",
    customerId: "CUS-005",
    companyId: "SP-03",
    status: "pending",
    contact: {
      name: "Sunwise Retail Chain",
      phone: "+91 98870 51005",
      email: "facilities@sunwise.example",
      address: "Chandkheda, Ahmedabad",
      city: "Ahmedabad",
      state: "Gujarat",
      pincode: "380015",
    },
    inverter: {
      brand: "Helios",
      model: "HLS-STR-25K",
      capacityKw: 25,
      category: "string_inverter",
      yearOfInstallation: "2024",
    },
    problem: {
      category: "No output / zero generation",
      description:
        "Store controller stopped producing since yesterday evening. No error on the display, generation meter reads 0 kW throughout the day.",
    },
    serviceMode: "on_site",
    timeline: [
      {
        at: new Date("2026-11-01T13:25:00"),
        actor: "Sunwise Retail Chain",
        actorRole: "customer",
        type: "created",
        title: "Repair request raised",
        detail: "25 kW Helios string inverter — zero generation.",
        toStatus: "pending",
      },
    ],
  },
  {
    requestId: "RPR-SEED-005",
    ref: "RPR-2026-0005",
    customerId: "CUS-009",
    companyId: "SP-01",
    status: "pending",
    contact: {
      name: "Rajasthan Coolers Pvt Ltd",
      phone: "+91 98870 51009",
      email: "admin@rajcoolers.example",
      address: "Alwar Industrial Area, Alwar",
      city: "Alwar",
      state: "Rajasthan",
      pincode: "301001",
    },
    inverter: {
      brand: "Voltrix",
      model: "VTX-3P-45K",
      capacityKw: 45,
      category: "string_inverter",
      yearOfInstallation: "2025",
    },
    problem: {
      category: "Fan or cooling fault",
      description:
        "Inverter fan runs continuously and the unit still shuts down on high ambient temperature. No error code is displayed.",
    },
    serviceMode: "on_site",
    timeline: [
      {
        at: new Date("2026-11-02T10:12:00"),
        actor: "Rajasthan Coolers Pvt Ltd",
        actorRole: "customer",
        type: "created",
        title: "Repair request raised",
        detail: "45 kW Voltrix inverter overheating — fan runs continuously.",
        toStatus: "pending",
      },
    ],
  },
  {
    requestId: "RPR-SEED-001",
    ref: "RPR-2026-0001",
    customerId: "CUS-001",
    companyId: "SP-01",
    status: "in_progress",
    contact: {
      name: "Rajasthan Agro Foods Pvt Ltd",
      phone: "+91 98870 51001",
      email: "ops@ragro.example",
      address: "RIICO Industrial Area, Ph-I, Jaipur",
      city: "Jaipur",
      state: "Rajasthan",
      pincode: "302013",
    },
    inverter: {
      brand: "Voltrix",
      model: "VTX-3P-110K",
      capacityKw: 110,
      category: "string_inverter",
      serialNumber: "VTX110K2400193",
      yearOfInstallation: "2025",
    },
    problem: {
      category: "Inverter tripping frequently",
      description:
        "110 kW inverter trips on over-voltage every afternoon around 15:00 and the plant stops generating for 20–30 minutes.",
      errorCode: "F-23",
    },
    serviceMode: "on_site",
    companyNote: "Engineer visit scheduled for 04 Nov, 10:00 – 12:00.",
    timeline: [
      {
        at: new Date("2026-11-02T07:45:00"),
        actor: "Rajasthan Agro Foods Pvt Ltd",
        actorRole: "customer",
        type: "created",
        title: "Repair request raised",
        detail: "110 kW Voltrix inverter tripping frequently (F-23).",
        toStatus: "pending",
      },
      {
        at: new Date("2026-11-02T08:20:00"),
        actor: "Neha Verma",
        actorRole: "vendor",
        type: "status",
        title: "Request accepted by Sunce Renewable",
        detail: "Engineer visit scheduled for 04 Nov, 10:00 – 12:00.",
        fromStatus: "pending",
        toStatus: "accepted",
      },
      {
        at: new Date("2026-11-02T09:10:00"),
        actor: "Vikram Singh",
        actorRole: "engineer",
        type: "status",
        title: "Repair in progress",
        detail: "On-site diagnosis started.",
        fromStatus: "accepted",
        toStatus: "in_progress",
      },
    ],
  },
];

async function seed() {
  await connectDb();

  await ServicePartner.bulkWrite(
    partners.map((partner) => ({
      updateOne: {
        filter: { partnerId: partner.partnerId },
        update: { $set: partner },
        upsert: true,
      },
    })),
  );

  await Customer.bulkWrite(
    customers.map((customer) => ({
      updateOne: {
        filter: { customerId: customer.customerId },
        update: { $set: customer },
        upsert: true,
      },
    })),
  );

  await RepairRequest.bulkWrite(
    requests.map((request) => ({
      updateOne: {
        filter: { requestId: request.requestId },
        update: { $set: request },
        upsert: true,
      },
    })),
  );

  console.log(
    `[seed] ${partners.length} repair companies, ${customers.length} customers, ${requests.length} repair requests`,
  );
  await disconnectDb();
}

seed().catch(async (error) => {
  console.error("[seed] failed:", error);
  await disconnectDb();
  process.exit(1);
});
