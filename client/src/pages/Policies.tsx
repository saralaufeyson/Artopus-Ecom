import { deliveryEstimate, useCommercePolicy } from '../utils/commercePolicy';
import React, { useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-toastify';
import { ArrowLeft, CheckCircle2, ShieldAlert } from 'lucide-react';

interface PolicySection {
  id: 'terms' | 'privacy' | 'refund' | 'shipping';
  number: number;
  title: string;
  content: string[];
}

interface PoliciesProps {
  activeTab: 'terms' | 'privacy' | 'refund' | 'shipping';
}

const Policies: React.FC<PoliciesProps> = ({ activeTab }) => {
  const navigate = useNavigate();
  const policy = useCommercePolicy();
  const rightPaneRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<{ [key: string]: HTMLButtonElement | null }>({});
  
  const sectionRefs = useRef<Record<PolicySection['id'], HTMLDivElement | null>>({ terms: null, privacy: null, refund: null, shipping: null });

  const routeMap = {
    terms: '/terms-and-conditions',
    privacy: '/privacy-policy',
    refund: '/return-refund-cancellation-policy',
    shipping: '/shipping-policy',
  };

const sections: PolicySection[] = [
  {
    id: 'terms',
    number: 1,
    title: 'Terms & Conditions',
    content: [
      'These Terms & Conditions govern your access to and use of https://artopusindia.com and the products and services offered by Sasirekha Creations. By accessing or using the Website, you agree to be bound by these Terms.',

      '1. Business Information',
      'Business Name: Sasirekha Creations',
      'Address:\nSecond Floor, BBMP 18/1/18, 12th Main Veerasagara Main Road, Back Side of Akkayamma Temple, Akshaya Sree Magnus Layout, Attur, Yelahanka, Bengaluru, Karnataka – 560064, India',
      'Email: contact@artopusindia.com\nPhone: +91 8073424401\nWebsite: https://artopusindia.com/',

      '2. Website Usage',
      'The Website is provided for browsing, purchasing products, and accessing information about Sasirekha Creations.',
      'By using the Website, you agree that you will:',
      '- Provide accurate information when placing an order or creating an account.',
      '- Use the Website only for lawful purposes.',
      '- Not attempt to gain unauthorized access to the Website or its systems.',
      '- Not interfere with the security or operation of the Website.',
      '- Not use the Website for fraudulent or abusive activities.',

      '3. Products and Product Information',
      'We make reasonable efforts to ensure that product descriptions, images, specifications, prices, and availability displayed on the Website are accurate.',
      'However, minor variations in colour, appearance, size, texture, or finish may occur due to screen settings, photography, manufacturing processes, or the nature of the product.',
      'We reserve the right to modify product information, pricing, availability, or specifications without prior notice.',

      '4. Orders and Acceptance',
      'When you place an order through the Website, you are making an offer to purchase the selected product.',
      'An order is considered accepted only after payment verification and confirmation by Sasirekha Creations.',
      'We reserve the right to accept, reject, or cancel an order for reasons including:',
      '- Product unavailability.',
      '- Incorrect pricing or product information.',
      '- Payment failure.',
      '- Incorrect customer information.',
      '- Suspected fraudulent or unauthorized transactions.',
      '- Any other legitimate operational reason.',
      'If an order is cancelled after payment has been received, an eligible refund will be processed according to our Refund Policy.',

      '5. Pricing and Payment',
      'All prices are displayed in Indian Rupees (INR), unless otherwise stated.',
      'Customers are responsible for providing accurate billing and payment information.',
      'Payments may be processed through authorized third-party payment gateways. Sasirekha Creations does not intentionally store complete card details, CVV, UPI PIN, or internet banking credentials.',

      '6. Shipping and Delivery',
      'Please refer to the shipping policy.',

      '7. Returns, Refunds and Cancellations',
      'Please refer to the Return and Refund policy.',
      'Customers are advised to review the applicable policy before placing an order.',

      '8. Customer Account',
      'If account registration is available, customers are responsible for maintaining the confidentiality of their login credentials and for all activities carried out through their account.',
      'Customers must immediately notify us if they suspect unauthorized access to their account.',

      '9. Intellectual Property',
      'All content available on the Website, including text, product images, photographs, graphics, logos, designs, trademarks, videos, and other materials, is owned by or licensed to Sasirekha Creations unless otherwise stated.',
      'You may not copy, reproduce, modify, distribute, publish, or commercially exploit Website content without prior written permission.',

      '10. Third-Party Services',
      'The Website may use third-party services, including payment gateways, logistics providers, hosting providers, analytics services, and other technology providers.',
      'Sasirekha Creations is not responsible for the availability, policies, or actions of independent third-party service providers.',

      '11. Limitation of Liability',
      'To the extent permitted by applicable law, Sasirekha Creations shall not be liable for indirect, incidental, special, or consequential losses arising from the use of the Website or purchase of products.',
      'Our liability relating to a particular order shall not exceed the amount paid by the customer for that order, except where otherwise required by applicable law.',

      '12. Website Availability',
      'We make reasonable efforts to keep the Website available and functioning properly. However, temporary interruptions may occur due to maintenance, technical issues, network failures, or circumstances beyond our control.',

      '13. Changes to These Terms',
      'Sasirekha Creations reserves the right to modify or update these Terms & Conditions at any time.',
      'Updated Terms will become effective when published on the Website. Customers are encouraged to review this page periodically.',

      '14. Governing Law and Jurisdiction',
      'These Terms & Conditions shall be governed by the laws of India.',
      'Any dispute arising from or relating to these Terms or the use of the Website shall be subject to the applicable courts having jurisdiction in Bengaluru, Karnataka.',

      '15. Contact Us',
      'Sasirekha Creations',
      'Second Floor, BBMP 18/1/18, 12th Main Veerasagara Main Road, Back Side of Akkayamma Temple, Akshaya Sree Magnus Layout, Attur, Yelahanka, Bengaluru, Karnataka – 560064, India',
      'Email: contact@artopusindia.com\nPhone: +91 8073424401\nWebsite: https://artopusindia.com/'
    ]
  },

  {
    id: 'privacy',
    number: 2,
    title: 'Privacy Policy',
    content: [
      'Sasirekha Creations respects your privacy and is committed to protecting your personal information. This Privacy Policy explains how we collect, use, store, and protect information when you visit or make a purchase through https://artopusindia.com',

      '1. Business Information',
      'Business Name: Sasirekha Creations',
      'Address:\nSecond Floor, BBMP 18/1/18, 12th Main Veerasagara Main Road, Back Side of Akkayamma Temple, Akshaya Sree Magnus Layout, Attur, Yelahanka, Bengaluru, Karnataka – 560064, India',
      'Email: contact@artopusindia.com\nPhone: +91 8073424401\nWebsite: https://artopusindia.com/',

      '2. Information We Collect',
      'When you use our Website or place an order, we may collect:',
      '- Full name',
      '- Mobile number',
      '- Email address',
      '- Billing and shipping address',
      '- Order details',
      '- Payment and transaction information',
      '- Customer support communications',
      '- IP address',
      '- Browser and device information',
      '- Website usage and cookie information',
      'We collect only information that is reasonably necessary to provide our services and operate the Website.',

      '3. How We Use Your Information',
      'We may use your information to:',
      '- Process and fulfill orders.',
      '- Deliver purchased products.',
      '- Confirm payments and transactions.',
      '- Provide customer support.',
      '- Send order confirmations, invoices, and delivery updates.',
      '- Process returns, refunds, cancellations, or other service requests.',
      '- Improve our Website, products, and services.',
      '- Prevent fraud, unauthorized transactions, and misuse.',
      '- Comply with applicable legal, tax, accounting, and regulatory requirements.',

      '4. Payment Information',
      'Payments may be processed through authorized third-party payment gateways.',
      'We do not intentionally store your complete debit card or credit card number, CVV, UPI PIN, internet banking password, or other sensitive payment credentials.',
      'Payment information is handled according to the applicable security and privacy practices of the payment service provider.',

      '5. Sharing of Personal Information',
      'We do not sell or rent your personal information.',
      'We may share necessary information with trusted third parties when required to provide our services, including:',
      '- Payment gateway and payment processing providers.',
      '- Courier and logistics partners.',
      '- Website hosting and technology providers.',
      '- Customer support and communication service providers.',
      '- Government authorities, regulators, or law-enforcement agencies when legally required.',
      'These parties may access only the information reasonably necessary to perform their services.',

      '6. Cookies and Similar Technologies',
      'Our Website may use cookies and similar technologies to:',
      '- Maintain Website functionality.',
      '- Remember user preferences.',
      '- Improve browsing experience.',
      '- Understand Website traffic and usage.',
      '- Improve our services.',
      'You may disable or manage cookies through your browser settings. However, disabling certain cookies may affect some Website functionality.',

      '7. Data Security',
      'We take reasonable technical, administrative, and organizational measures to protect personal information against unauthorized access, disclosure, alteration, misuse, or destruction.',
      'However, no method of transmission or electronic storage can be guaranteed to be completely secure.',

      '8. Data Retention',
      'We retain personal information only for as long as reasonably necessary to:',
      '- Fulfill orders and provide services.',
      '- Maintain business and transaction records.',
      '- Meet legal, tax, accounting, and regulatory requirements.',
      '- Resolve disputes and enforce our agreements.',
      'When information is no longer required, it may be deleted or securely disposed of, subject to applicable legal requirements.',

      '9. Your Privacy Rights',
      'Subject to applicable law, you may contact us to request:',
      '- Access to personal information held by us.',
      '- Correction of inaccurate information.',
      '- Updating of your contact information.',
      '- Deletion of information where legally permissible.',
      '- Information regarding how your personal data is being used.',
      'Requests can be made using the contact details provided below.',

      '10. Children’s Privacy',
      'Our Website is not intended to knowingly collect personal information directly from children without appropriate parental or legal guardian involvement.',
      'If you believe that a child has provided personal information to us without appropriate consent, please contact us so that we can take appropriate action.',

      '11. Third-Party Websites',
      'Our Website may contain links to third-party websites or services. We are not responsible for the privacy practices, content, or security of third-party websites.',
      'We recommend reviewing the privacy policies of third-party websites before providing them with personal information.',

      '12. Changes to This Privacy Policy',
      'We may update this Privacy Policy from time to time to reflect changes in our services, technology, legal requirements, or business practices.',
      'Any updated version will be published on this page with the revised effective or update date.',

      '13. Contact Us',
      'If you have questions, concerns, or requests regarding this Privacy Policy or your personal information, please contact us:',
      'Sasirekha Creations',
      'Second Floor, BBMP 18/1/18, 12th Main Veerasagara Main Road, Back Side of Akkayamma Temple, Akshaya Sree Magnus Layout, Attur, Yelahanka, Bengaluru, Karnataka – 560064, India',
      'Email: contact@artopusindia.com\nPhone: +91 8073424401\nWebsite: https://artopusindia.com/'
    ]
  },

  {
    id: 'shipping',
    number: 3,
    title: 'Shipping Policy',
    content: [
      `Policy version: ${policy?.version || 'artopus-india-2026-11-18'}`,
      '1. Shipping coverage and charge',
      'Shipping is available within India only, subject to serviceability of the delivery PIN code. Checkout checks the address before payment.',
      'A fixed ₹99 shipping charge applies once per order, not per item. ₹99 includes applicable shipping GST. Product taxes and the full payable total are shown at checkout before payment.',
      '2. Processing and delivery estimates',
      deliveryEstimate(policy),
      'Custom and personalized product timelines must be communicated before purchase. Delivery estimates can vary with courier operations, destination and holidays; they are not guaranteed dates.',
      '3. Tracking and delivery issues',
      'Available dispatch and shipment tracking details appear in your order history. Please provide a complete and accurate delivery address.',
      'Report delayed or missing deliveries through Returns & Grievances (/returns), or contact@artopusindia.com. Statutory consumer rights, including applicable remedies for late delivery, remain available.',
      '4. Damaged, defective, incorrect or materially misrepresented products',
      'Contact Artopus with your order reference and description. Photos may help investigation but are not a mandatory condition for submitting a complaint. Artopus bears applicable reverse shipping costs for these issues.',
      'Contact: contact@artopusindia.com · +91 8073424401',

    ]
  },

  {
    id: 'refund',
    number: 4,
    title: 'Return & Refund Policy',
    content: [
      `Policy version: ${policy?.version || 'artopus-india-2026-11-18'}`,
      '1. Discretionary returns',
      'Non-personalized prints and standard merchandise are eligible for discretionary returns requested within seven calendar days from actual delivery. The window runs through the end of the seventh day in India time. Original paintings and custom or personalized artworks are excluded from discretionary returns.',
      'Eligibility is determined for the option purchased, including prints of original paintings. In mixed orders, select the items and quantities you want to return. Customers pay reverse shipping for discretionary returns.',
      '2. Statutory complaints',
      'Discretionary exclusions and the seven-day window do not restrict statutory consumer rights. Damaged, defective, incorrect, materially misrepresented products, and late or missing delivery can be reported separately. Applicable statutory remedies remain available for originals and custom products too.',
      'Artopus bears applicable reverse shipping costs for damaged, defective, incorrect or materially misrepresented products. Contact Artopus to arrange the applicable remedy.',
      '3. Cancellations',
      policy?.operationalApproved ? 'Standard orders may be cancelled before dispatch without cancellation fees. Custom orders may be cancelled before production starts; later requests require manual review. Select individual items when only part of an order needs cancellation.' : 'Contact Artopus to confirm cancellation arrangements before purchasing custom work. Statutory rights remain available.',
      '4. Refunds',
      policy?.operationalApproved ? `Approved refunds are targeted for initiation within ${policy.refundInitiationBusinessDays} business days, subject to applicable legal requirements. Refunds use the original payment method. Bank or payment-provider posting times can vary.` : 'Refunds use the original payment method. Initiation timing is confirmed with the approved request, subject to applicable legal requirements.',
      'A refund is shown as completed only after provider verification or documented evidence of a completed manual refund. Requested, approved and pending refunds are not completed refunds.',
      'When all items are cancelled before dispatch, the order shipping charge is included once, including when cancellation requests are submitted separately. Treatment of shipping for partial cancellations, partial returns and additional statutory remedies requires case review; no unapproved fee is deducted automatically.',
      '5. Submit and track a request',
      'Sign in and open Returns & Grievances (/returns), select the order, purchased items and reason, and retain the request reference. Track acknowledgement, review and refund status there. For an order without recorded delivery or historical policy terms, request manual review through a grievance.',
      policy?.operationalApproved ? `Grievances are acknowledged within ${policy.grievanceAcknowledgementHours} hours and targeted for resolution within one month, subject to applicable legal requirements.` : 'Submit a grievance to receive a reference for tracking acknowledgement and resolution. Applicable legal requirements continue to apply.',
      'You may also contact contact@artopusindia.com or +91 8073424401. No term in this policy removes statutory rights or remedies.',

    ]
  }
];
  // Sync scroll position when activeTab prop changes & update SEO title
  useEffect(() => {
    const metaTitles = {
      terms: 'Terms and Conditions - Artopus India',
      privacy: 'Privacy Policy - Artopus India',
      refund: 'Return, Refund and Cancellation Policy - Artopus India',
      shipping: 'Shipping Policy - Artopus India',
    };
    document.title = metaTitles[activeTab];

    const targetRef = sectionRefs.current[activeTab];
    if (targetRef && rightPaneRef.current) {
      const topOffset = targetRef.offsetTop - rightPaneRef.current.offsetTop;
      rightPaneRef.current.scrollTo({
        top: topOffset,
        behavior: 'auto',
      });
    }
  }, [activeTab]);

  // Center the horizontal scroll tab for mobile
  useEffect(() => {
    const activeTabButton = tabRefs.current[activeTab];
    if (activeTabButton) {
      activeTabButton.scrollIntoView({
        behavior: 'auto',
        block: 'nearest',
        inline: 'center',
      });
    }
  }, [activeTab]);

  const handleTabClick = (id: 'terms' | 'privacy' | 'refund' | 'shipping') => {
    navigate(routeMap[id]);
  };

  const handleAccept = () => {
    localStorage.setItem('policiesAccepted', 'true');
    localStorage.setItem('policiesAcceptedAt', new Date().toISOString());
    toast.success('Thank you for accepting the Terms of Service & Policies!', {
      position: 'bottom-right',
      autoClose: 3500,
    });
    navigate(-1);
  };

  const handleDecline = () => {
    toast.warning('You declined the terms. Some marketplace services may require agreement.', {
      position: 'bottom-right',
    });
    navigate('/');
  };

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-[#111111] text-gray-900 dark:text-[#F3F4F6] relative overflow-hidden flex flex-col justify-center py-16 px-4 md:px-8 transition-colors duration-200">
      <div className="max-w-6xl mx-auto w-full relative z-10">
        {/* Back Button */}
        <button
          onClick={() => navigate(-1)}
          className="flex items-center gap-2 text-gray-500 dark:text-gray-400 hover:text-gray-950 dark:hover:text-white mb-6 group transition-colors"
        >
          <ArrowLeft size={18} className="group-hover:-translate-x-1 transition-transform" />
          <span>Back to marketplace</span>
        </button>

        {/* Page Header */}
        <div className="text-center mb-10">
          <h1 className="text-4xl md:text-5xl font-black tracking-tight text-gray-950 dark:text-white mb-2">
            {{ terms: 'Terms & Conditions', privacy: 'Privacy Policy', refund: 'Returns, Refunds & Cancellations', shipping: 'Shipping Policy' }[activeTab]}
          </h1>
          <p className="text-gray-500 dark:text-gray-400 text-sm max-w-lg mx-auto">
            Please read the conditions, return policies, and privacy terms before continuing.
          </p>
        </div>

        {/* Layout Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 bg-white dark:bg-[#1e1e1e] rounded-[2.5rem] border border-gray-200 dark:border-gray-800 shadow-2xl overflow-hidden p-6 md:p-10 transition-colors duration-200">
          
          {/* Left Navigation Sidebar */}
          <div className="lg:col-span-4 flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-gray-200 dark:border-gray-800 pb-6 lg:pb-0 lg:pr-8">
            <div className="flex flex-row overflow-x-auto whitespace-nowrap gap-2 pb-4 lg:pb-0 lg:flex-col lg:space-y-2 scrollbar-thin scrollbar-thumb-logo-purple/35">
              {sections.map((sec) => {
                const isActive = activeTab === sec.id;
                return (
                  <button
                    key={sec.id}
                    aria-current={isActive ? 'page' : undefined}
                    ref={(el) => { tabRefs.current[sec.id] = el; }}
                    onClick={() => handleTabClick(sec.id)}
                    className={`shrink-0 text-left px-5 py-3 lg:py-4 rounded-2xl font-bold transition-all flex items-center justify-between gap-3 group ${
                      isActive
                        ? 'bg-logo-purple/10 text-logo-purple border border-logo-purple/20'
                        : 'text-gray-600 dark:text-gray-400 hover:text-logo-purple dark:hover:text-white hover:bg-gray-100 dark:hover:bg-white/[0.02] border border-transparent'
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <span className={`text-xs px-2 py-1 rounded-md font-black ${
                        isActive ? 'bg-logo-purple text-white' : 'bg-gray-200 dark:bg-gray-800 text-gray-500 dark:text-gray-400'
                      }`}>
                        {sec.number}
                      </span>
                      <span>{sec.title}</span>
                    </span>
                    <span className={`hidden lg:inline text-lg transition-transform ${
                      isActive ? 'translate-x-0' : 'opacity-0 group-hover:opacity-100 group-hover:translate-x-1'
                    }`}>
                      →
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="hidden lg:block mt-8 p-5 bg-gray-50 dark:bg-white/[0.01] rounded-2xl border border-gray-200 dark:border-gray-800/60">
              <div className="flex gap-3 items-start">
                <ShieldAlert className="text-logo-purple shrink-0 mt-0.5" size={18} />
                <div>
                  <p className="text-xs font-bold text-gray-950 dark:text-white mb-1">Legal Binding</p>
                  <p className="text-[11px] text-gray-500 dark:text-gray-400 leading-relaxed">
                    By clicking Accept, you consent to the terms governed under the Indian Information Technology Act, 2000.
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Right Scrollable Content Pane */}
          <div className="lg:col-span-8 flex flex-col h-[55vh] lg:h-[60vh] justify-between">
            <div
              ref={rightPaneRef}
              className="flex-1 overflow-y-auto pr-4 space-y-12 custom-scrollbar"
              style={{
                scrollbarWidth: 'thin',
                scrollbarColor: '#8b5cf6 transparent',
              }}
            >
              {sections.map((sec) => (
                <div
                  key={sec.id}
                  ref={(element) => { sectionRefs.current[sec.id] = element; }}
                  className="space-y-4 pt-4"
                >
                  <h3 className="text-2xl font-black text-logo-purple flex items-center gap-2">
                    <span>{sec.number}.</span>
                    <span>{sec.title}</span>
                  </h3>
                  <div className="space-y-4 text-gray-600 dark:text-gray-300 text-sm leading-relaxed font-medium">
                    {sec.content.map((para, pIdx) => (
                      <p key={pIdx}>{para}</p>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            {/* Action Buttons Section */}
            <div className="border-t border-gray-200 dark:border-gray-800 pt-6 mt-6 flex flex-col sm:flex-row gap-4 items-center justify-between">
              <div className="flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
                <CheckCircle2 className="text-logo-purple" size={16} />
                <span>Shipping and return terms: 18 November 2026</span>
              </div>
              <div className="flex gap-4 w-full sm:w-auto">
                <button
                  onClick={handleDecline}
                  className="flex-1 sm:flex-initial px-8 py-3.5 border border-logo-purple/40 hover:border-logo-purple text-logo-purple hover:bg-logo-purple/5 font-bold rounded-2xl transition-all"
                >
                  Decline
                </button>
                <button
                  onClick={handleAccept}
                  className="flex-1 sm:flex-initial px-10 py-3.5 bg-logo-purple hover:bg-logo-purple/90 text-white font-black rounded-2xl shadow-lg shadow-logo-purple/10 transition-all hover:-translate-y-0.5"
                >
                  Accept
                </button>
              </div>
            </div>

          </div>

        </div>
      </div>
    </div>
  );
};

export default Policies;
