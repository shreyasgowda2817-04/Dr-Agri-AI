from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from app.core.database import get_mongo_db
from app.api.dependencies import get_current_user
from app.models.user import UserResponse
import io
from reportlab.lib.pagesizes import A4
from reportlab.lib import colors
from reportlab.platypus import SimpleDocTemplate, Table, TableStyle, Paragraph, Spacer
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle

router = APIRouter()


@router.get("/{order_ref}/pdf")
async def download_invoice_pdf(
    order_ref: str,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    """Generates a GST-aware PDF invoice for an authorized buyer, seller, or admin."""
    uid = str(current_user.id)
    role_val = str(getattr(current_user.role, "value", current_user.role) or "").upper().split(".")[-1]
    order = await db["orders"].find_one({"order_ref": order_ref})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    is_owner = str(order.get("user_id") or "") == uid
    is_admin = role_val in {"ADMIN", "SUPER_ADMIN", "WAREHOUSE_MANAGER"}
    is_seller_item = any(str(it.get("seller_id") or "") == uid for it in (order.get("items") or []))
    if not (is_owner or is_admin or (role_val == "SELLER" and is_seller_item)):
        raise HTTPException(status_code=403, detail="Not authorized to download this invoice.")

    buffer = io.BytesIO()
    doc = SimpleDocTemplate(buffer, pagesize=A4, rightMargin=30, leftMargin=30, topMargin=30, bottomMargin=18)
    elements = []
    styles = getSampleStyleSheet()

    title_style = ParagraphStyle("TitleStyle", parent=styles["Heading1"], fontSize=22, textColor=colors.HexColor("#047857"))
    normal_style = styles["Normal"]

    inv_num = order.get("invoice_number") or f"INV-{order.get('order_ref')}"
    elements.append(Paragraph("<b>Dr Agri AI</b>", title_style))
    elements.append(Paragraph("Agricultural Commerce & Agronomy Fulfillment<br/>Bengaluru, Karnataka, India", normal_style))
    elements.append(Spacer(1, 16))

    elements.append(Paragraph(f"<b>TAX INVOICE</b> ({inv_num})", styles["Heading2"]))
    elements.append(Paragraph(f"<b>Order Reference:</b> {order.get('order_ref')}", normal_style))
    created_val = order.get("created_at")
    created_at_str = created_val.strftime("%Y-%m-%d %H:%M") if hasattr(created_val, "strftime") else str(created_val or "N/A")
    elements.append(Paragraph(f"<b>Date:</b> {created_at_str}", normal_style))
    elements.append(Paragraph(f"<b>Billed To:</b> {current_user.name} ({current_user.email})", normal_style))
    elements.append(Paragraph(f"<b>Shipping Address:</b> {order.get('shipping_address') or 'N/A'}", normal_style))
    elements.append(Paragraph(f"<b>Payment Method:</b> {str(order.get('payment_method') or 'online').upper()} ({order.get('payment_status') or order.get('status')})", normal_style))
    elements.append(Spacer(1, 16))

    data = [["Item Description", "Qty", "Unit Price", "GST%", "Total"]]
    for item in order.get("items", []):
        qty = int(item.get("quantity") or 1)
        price = float(item.get("price") or 0.0)
        gst_r = float(item.get("gst_rate") or 0.0)
        variant_suffix = f" ({item.get('variant_label')})" if item.get("variant_label") else ""
        data.append([
            f"{item.get('name', 'Product')}{variant_suffix}",
            str(qty),
            f"INR {price:.2f}",
            f"{gst_r:.0f}%",
            f"INR {(qty * price):.2f}",
        ])

    table = Table(data, colWidths=[215, 45, 90, 55, 95])
    table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#047857")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.whitesmoke),
        ("ALIGN", (0, 0), (-1, -1), "CENTER"),
        ("ALIGN", (0, 1), (0, -1), "LEFT"),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ("BOTTOMPADDING", (0, 0), (-1, 0), 10),
        ("BACKGROUND", (0, 1), (-1, -1), colors.HexColor("#F8FAFC")),
        ("GRID", (0, 0), (-1, -1), 0.75, colors.HexColor("#CBD5E1")),
    ]))
    elements.append(table)
    elements.append(Spacer(1, 16))

    subtotal_v = float(order.get("subtotal") or 0.0)
    discount_v = float(order.get("discount_applied") or 0.0)
    delivery_v = float(order.get("delivery_fee") or 0.0)
    gst_v = float(order.get("gst_total") or 0.0)
    total_v = float(order.get("total_amount") or max(0.0, subtotal_v - discount_v + delivery_v))

    totals_data = [
        ["Items Subtotal:", f"INR {subtotal_v:.2f}"],
        ["Coupon / Offer Discount:", f"- INR {discount_v:.2f}"],
        ["Delivery Charges:", f"INR {delivery_v:.2f}"],
        ["Included GST Component:", f"INR {gst_v:.2f}"],
        ["Grand Total:", f"INR {total_v:.2f}"],
    ]
    totals_table = Table(totals_data, colWidths=[355, 145])
    totals_table.setStyle(TableStyle([
        ("ALIGN", (0, 0), (0, -1), "RIGHT"),
        ("ALIGN", (1, 0), (1, -1), "RIGHT"),
        ("FONTNAME", (0, -1), (1, -1), "Helvetica-Bold"),
        ("TEXTCOLOR", (1, 1), (1, 1), colors.HexColor("#B91C1C")),
        ("LINEABOVE", (0, -1), (1, -1), 1, colors.HexColor("#0F172A")),
    ]))
    elements.append(totals_table)

    elements.append(Spacer(1, 32))
    elements.append(Paragraph("<i>Thank you for shopping with Dr Agri AI! For support, contact help@dragri.ai.</i>", styles["Italic"]))

    doc.build(elements)
    pdf_bytes = buffer.getvalue()
    buffer.close()

    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f"attachment; filename=invoice_{order.get('order_ref')}.pdf"},
    )
